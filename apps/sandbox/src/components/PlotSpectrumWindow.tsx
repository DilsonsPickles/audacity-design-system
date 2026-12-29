import React from 'react';
import { Dialog, DialogFooter, EffectHeader, TextInput, Dropdown, Button, ToolButton, ContextMenu, ContextMenuItem, Icon, Tooltip, TOOLTIP_DELAY_MS, useTheme, toast, usePreferences, Table, TableHeader, TableHeaderCell, TableBody, TableRow, TableCell } from '@audacity-ui/components';
import {
  computeAnalysis, isCorrelation, linearTicks, type SpectrumAlgorithmId, spectrumDbAt, frequencyTicks, formatHzTick, noteName, formatHz, formatPlotTime, formatPlotDuration,
  frequencyToAxis, axisToFrequency, zoomDbView, rangeDbView, panDbView, climbToSummit, refinePeak, dbViewSpan, scrollDbView, DB_MAX_RANGE, dbAxisTicks, type DbView,
  WINDOW_FUNCTIONS, SPECTRUM_SIZES, SPECTRUM_ALGORITHMS, type Spectrum, type WindowFunctionId,
} from '../utils/spectrum';
import { colors, darkColors } from '@audacity-ui/tokens';
import { downloadBlob } from '../utils/downloadBlob';
import { spectrumExportText, parseSpectrumFile, type SpectrumFileMeta, type SpectrumFileRead } from '../utils/spectrumFile';
import { useSpectrumZoom } from '../hooks/useSpectrumZoom';
import { SpectrumScrollbar } from './SpectrumScrollbar';
import { PopoutPanel } from './editor/PopoutPanel';
import './PlotSpectrumWindow.css';

/**
 * PLOT SPECTRUM (2026-11-16, the Figma "Plot spectrum" flow in 44 -
 * Analyzers, "build it with click-to-focus and a Select action"): a
 * NON-MODAL window — the project stays usable, so a selection is made,
 * PLOTTED, another made and plotted beside it, to COMPARE (Audacity 3's
 * Frequency Analysis replaced its one curve on every Replot). Every curve
 * is a row in the table; ONE set of Algorithm / Function / Size applies to
 * all of them, re-plotted when it changes, so a comparison stays fair.
 * ONE curve is always SELECTED — the readout reads it, it is drawn on top —
 * and a click on a row selects it (2026-12-03; the others are not dimmed) and
 * changes nothing in the project. (A row's SELECT action, which put the
 * project's selection back to the range it was plotted from, was removed on
 * 2026-12-08.)
 */

export interface PlotSpectrumTrack {
  id: number | string;
  name: string;
  /** the track's colour name from the clip palette ('blue', 'violet', …) —
   *  a new plot takes the first track's colour (2026-11-17) */
  color?: string;
}

export interface PlotSpectrumSource {
  startTime: number;
  endTime: number;
  /** the tracks the selection covers, in order */
  tracks: PlotSpectrumTrack[];
}

export interface PlotSpectrumWindowProps {
  isOpen: boolean;
  onClose: () => void;
  os?: 'macos' | 'windows';
  /** the project's selection now, or null with none to plot */
  selection: PlotSpectrumSource | null;
  /** mono samples of a range on some tracks, or null when there is no audio —
   *  now or a moment later (a stretched or pitched clip is rendered first) */
  readRegion: (trackIds: (number | string)[], startTime: number, endTime: number) => RegionReading | null | Promise<RegionReading | null>;
  /** whether the selection has any audio to read, known BEFORE a press
   *  (2026-12-28): false dims Plot spectrum and the selection bar says so;
   *  undefined = not known (the press finds out) */
  selectionHasAudio?: boolean;
  /** open as an OS window (the default); false = the in-app window */
  osWindow?: boolean;
}

/** `altered`: the range has a stretched or pitch-shifted clip, read from its
 *  original audio (AC18) — the window warns */
type RegionReading = { samples: Float32Array; sampleRate: number; rates?: number[]; altered?: boolean };

interface Plot {
  id: number;
  name: string;
  colour: string;
  /** the project range it was plotted from; null for an IMPORTED curve */
  source: PlotSpectrumSource | null;
  /** the audio it was plotted from, re-plotted when the settings change; absent for an imported curve */
  samples?: Float32Array;
  sampleRate: number;
  /** an IMPORTED curve (2026-12-08): its levels as the file gave them, fixed
   *  whatever the window's settings, and what the file said about itself */
  imported?: { spectrum: Spectrum; algorithm: SpectrumAlgorithmId; size?: number; windowFn?: WindowFunctionId; track?: string; startTime?: number; endTime?: number };
  /** off the graph, still in the table (the row's eye) */
  hidden?: boolean;
  /** LOCKED SETTINGS (2026-12-28, the spec's AC28 — "Compare plot settings"):
   *  the size and window function the curve keeps whatever the window's
   *  settings, shown in its label; unset = it follows the settings, as every
   *  curve does in Audacity 3. An imported curve is always locked — its
   *  levels are the file's. */
  locked?: { size: number; windowFn: WindowFunctionId };
}

/** Curve colours on the dark graph — distinct from each other and from the
 *  grid; the FALLBACK for a track with no palette colour */
export const PLOT_COLOURS = ['#B6F35A', '#FFC542', '#6FC3FF', '#FF7A9C', '#C79BFF', '#5EE0C1', '#FF9F5A', '#F2F2F2'];

/** The clip palette's names, in the track palette's order — the row menu's
 *  choices, resolved to each colour's clip-header hex (vivid pastels that
 *  read on the dark graph) */
export const PLOT_COLOUR_CHOICES = ['blue', 'violet', 'magenta', 'teal', 'cyan', 'green', 'orange', 'red', 'yellow'] as const;

/** The visible dB span, zoomed by the magnifiers (Audacity 3's slider zooms the same axis) */
export const DB_RANGES = [144, 120, 96, 72, 48, 24];
/** The graph OPENS ALL THE WAY ZOOMED OUT, the whole 144 dB (2026-12-08, "the graph
 *  should start all the way zoomed out" — it opened at 96, Audacity 3's slider default) */
const DEFAULT_RANGE_INDEX = 0;

/** At most this many samples of a selection are analysed — the START of a
 *  longer one, with a warning (the spec's AC17). Audacity 3.7.9's cutoff is
 *  134,217,728 (about 46 minutes at 48 kHz); the prototype keeps ten million
 *  (3.5 minutes at 48 kHz), since half a gigabyte of samples is too much for a
 *  browser (2026-12-08, my call) */
export const MAX_ANALYSED_SAMPLES = 10 * 1024 * 1024;

/** How every curve is drawn (2026-12-14): OUTLINED — the line over a faint
 *  body, as it always was — or FILLED, a solid body under the line */
type CurveStyle = 'outlined' | 'filled';
type PlotSpectrumSettings = { algorithm: SpectrumAlgorithmId; size: number; windowFn: WindowFunctionId; linear: boolean; grid: boolean; mixTracks: boolean; curveStyle: CurveStyle };
const DEFAULT_SETTINGS: PlotSpectrumSettings = { algorithm: 'spectrum', size: 1024, windowFn: 'hann', linear: false, grid: true, mixTracks: false, curveStyle: 'outlined' };
/** The stored settings, each field checked: one the window does not know is the default */
function readSettings(stored: { algorithm?: unknown; size?: unknown; windowFn?: unknown; linear?: unknown; grid?: unknown; mixTracks?: unknown; curveStyle?: unknown } | undefined): PlotSpectrumSettings {
  const s = stored ?? {};
  return {
    algorithm: SPECTRUM_ALGORITHMS.find((a) => a.id === s.algorithm)?.id ?? DEFAULT_SETTINGS.algorithm,
    size: typeof s.size === 'number' && SPECTRUM_SIZES.includes(s.size) ? s.size : DEFAULT_SETTINGS.size,
    windowFn: WINDOW_FUNCTIONS.find((w) => w.id === s.windowFn)?.id ?? DEFAULT_SETTINGS.windowFn,
    linear: typeof s.linear === 'boolean' ? s.linear : DEFAULT_SETTINGS.linear,
    grid: typeof s.grid === 'boolean' ? s.grid : DEFAULT_SETTINGS.grid,
    mixTracks: typeof s.mixTracks === 'boolean' ? s.mixTracks : DEFAULT_SETTINGS.mixTracks,
    curveStyle: s.curveStyle === 'filled' || s.curveStyle === 'outlined' ? s.curveStyle : DEFAULT_SETTINGS.curveStyle,
  };
}

/** PRESETS (2026-12-28, "add the preset action bar into the plot
 *  spectrum", the spec's AC23 — "the current settings (algorithm, size,
 *  window function, axis, grids) as a named preset"): what a preset holds,
 *  the effects' "Default preset" standing for Audacity 3's defaults */
export const DEFAULT_PRESET_NAME = 'Default preset';
/** what the eye and the lock say while another algorithm than Spectrum is picked */
const COMPARE_ONLY_NOTE = 'Curves are compared with the Spectrum algorithm';
type PresetSettings = Pick<PlotSpectrumSettings, 'algorithm' | 'size' | 'windowFn' | 'linear' | 'grid'>;
const presetSettingsOf = (s: PlotSpectrumSettings): PresetSettings =>
  ({ algorithm: s.algorithm, size: s.size, windowFn: s.windowFn, linear: s.linear, grid: s.grid });
const samePresetSettings = (a: PresetSettings, b: PresetSettings) =>
  a.algorithm === b.algorithm && a.size === b.size && a.windowFn === b.windowFn && a.linear === b.linear && a.grid === b.grid;

/** Naming a preset: Save preset… (a name another preset has REPLACES it,
 *  and the button says so) and Rename preset… (a taken name cannot be
 *  used). The default's name is never available. */
function PresetNameDialog({ mode, initialName, takenNames, os, onCommit, onClose }: {
  mode: 'save' | 'rename';
  initialName: string;
  takenNames: string[];
  os?: 'macos' | 'windows';
  onCommit: (name: string) => void;
  onClose: () => void;
}) {
  const { theme } = useTheme();
  const [draft, setDraft] = React.useState(initialName);
  const fieldRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    const t = window.setTimeout(() => {
      const input = fieldRef.current?.querySelector('input');
      if (!input) return;
      input.setAttribute('aria-label', 'Preset name');
      input.focus();
      input.select();
    }, 60);
    return () => window.clearTimeout(t);
  }, []);
  const name = draft.trim();
  const isDefault = name.toLowerCase() === DEFAULT_PRESET_NAME.toLowerCase();
  const taken = takenNames.some((n) => n.toLowerCase() === name.toLowerCase());
  const problem = isDefault ? 'The default preset cannot be changed'
    : mode === 'rename' && taken ? 'Another preset has this name'
      : null;
  const replaces = mode === 'save' && taken && !isDefault;
  const canCommit = name !== '' && problem === null;
  const commit = () => { if (canCommit) onCommit(name); };
  return (
    <Dialog
      isOpen
      title={mode === 'save' ? 'Save preset' : 'Rename preset'}
      onClose={onClose}
      closeOnClickOutside={false}
      os={os}
      width={360}
      minHeight={0}
      footer={(
        <DialogFooter
          primaryText={mode === 'rename' ? 'Rename' : replaces ? 'Replace' : 'Save'}
          secondaryText="Cancel"
          primaryDisabled={!canCommit}
          onPrimaryClick={commit}
          onSecondaryClick={onClose}
        />
      )}
    >
      <div
        ref={fieldRef}
        data-plot-preset-name
        style={{ display: 'flex', flexDirection: 'column', gap: 8, fontSize: 12 }}
        onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); commit(); } }}
      >
        <TextInput value={draft} onChange={setDraft} width="100%" error={problem !== null} />
        {problem
          ? <span data-plot-preset-name-problem style={{ color: theme.semantic.error.text }}>{problem}</span>
          : replaces && <span style={{ color: theme.foreground.text.secondary }}>Replaces the preset with this name</span>}
      </div>
    </Dialog>
  );
}

/** The curves' table, the v2 design's (2026-12-09): its columns (no width =
 *  takes the room left — the design's are 150 each) and the body's height —
 *  it hugs its rows, FOUR (the table's 40px rows and their 1px lines) before
 *  it scrolls. No Track column: the selection bar names the track. */
const PLOT_TABLE_COLUMNS: { name: string; width?: number; label?: string }[] = [
  // the eye has a column of its own at the left (2026-12-09, "separate
  // column on the left for the eye visible icon please"): no heading text,
  // named for screen readers
  { name: '', width: 36, label: 'Visible' },
  // THE ROW'S LOCK (2026-12-28): its own column beside the eye, no heading
  { name: '', width: 36, label: 'Settings locked' },
  { name: 'Curve' },
  { name: 'Start time', width: 140 },
  { name: 'Finish time', width: 140 },
  { name: 'Duration', width: 120 },
  // the ⋯ alone (2026-12-09, "let's tuck the export and delete into the 3dot
  // menu on the table line items"): 68 holds the heading "Actions"
  { name: 'Actions', width: 68 },
];
const PLOT_TABLE_MAX_BODY = 4 * 41;

/** NICE AND SKINNY (2026-12-09, "let's work on responsive behaviour so this
 *  window can be nice and skinny", then "400 min is fine"): the window
 *  narrows to `MIN_WIDTH`, and what gives way goes by the CONTENT's own
 *  width (the window's less its padding) — WIDE as designed; MEDIUM under
 *  688 (a 720 window): the Start and Finish columns go, the settings take
 *  two rows, the readout two lines; NARROW under 488 (a 520 window): each
 *  setting a row of its own, the tool row's checkboxes under its buttons,
 *  the times a second line under the curve */
export const MIN_WIDTH = 400;
export type PlotWidthTier = 'wide' | 'medium' | 'narrow';
/** THE TABLE'S TOOLTIPS (2026-12-29, "Can we get some tooltips on the
 *  show/hide eye icon and the lock icon?"): the clip properties panel's way —
 *  the nearest `data-tooltip` under the pointer, shown above its middle after
 *  TOOLTIP_DELAY_MS, gone on leaving, a press or a wheel — the design
 *  system's Tooltip, never a browser `title`, portalled into the window the
 *  control is in (the OS window is another document). */
function useHoverTip() {
  const [tip, setTip] = React.useState<{ text: string; x: number; y: number; body: Element } | null>(null);
  const timer = React.useRef<number | null>(null);
  const armed = React.useRef<HTMLElement | null>(null);
  const clear = () => { if (timer.current !== null) { window.clearTimeout(timer.current); timer.current = null; } };
  const hide = () => { clear(); armed.current = null; setTip(null); };
  React.useEffect(() => clear, []);
  const onMouseOver = (e: React.MouseEvent) => {
    const el = (e.target as HTMLElement).closest<HTMLElement>('[data-tooltip]');
    const text = el?.dataset.tooltip;
    if (!el || !text) { hide(); return; }
    if (el === armed.current) { if (tip && tip.text !== text) setTip({ ...tip, text }); return; }
    clear();
    armed.current = el;
    setTip(null);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      const r = el.getBoundingClientRect();
      setTip({ text: el.dataset.tooltip ?? text, x: r.left + r.width / 2, y: r.top, body: el.ownerDocument.body });
    }, TOOLTIP_DELAY_MS);
  };
  const onMouseOut = (e: React.MouseEvent) => {
    const from = (e.target as HTMLElement).closest<HTMLElement>('[data-tooltip]');
    const to = e.relatedTarget instanceof Node ? e.relatedTarget : null;
    if (from && to && from.contains(to)) return;
    hide();
  };
  const node = tip ? <Tooltip content={tip.text} x={tip.x} y={tip.y} container={tip.body} /> : null;
  return { node, handlers: { onMouseOver, onMouseOut, onMouseDown: hide, onWheel: hide } };
}

/** The least content width that holds Algorithm, Function and Size on one
 *  row beside the tool buttons (2026-12-29): labels, a 104px Size, the four
 *  buttons, and about 100px for each of the other two. */
export const SETTINGS_ROW_MIN = 640;

export function widthTier(contentPx: number): PlotWidthTier {
  if (contentPx <= 0 || contentPx >= 688) return 'wide';
  return contentPx >= 488 ? 'medium' : 'narrow';
}

/** The window opens at the v2 frame's size, 800 × 868 — shorter on a screen
 *  that cannot hold it (a 13-inch laptop's), never under the 760 the OS
 *  window's least height is (main.cjs) */
const OPEN_WIDTH = 800;
// 680 (2026-12-29, "Again, I think it's too tall" — it was 913, which on a
// 982pt display gave the graph ~530pt): the window's natural height with
// one curve and the graph at its full 320, measured at 672; more curves or
// a message take their room from the graph (down to its 160) before the
// body scrolls. The least height is the same (AC9: never smaller than it
// opens), main.cjs's minHeight
const OPEN_HEIGHT = 680;
export const LEAST_HEIGHT = 680;

/** The message area's one message: an info, a warning or an error (2026-12-28) */
export interface PlotMessage { kind: 'info' | 'warning' | 'error'; text: string }
// the toasts' glyphs: info the circled i, warning the outline triangle,
// error the crossed circle
export const STRETCHED_WARNING = 'Stretched or pitch-shifted clips are analysed from their original audio, so frequencies and notes may differ from what you hear';
const MESSAGE_ICONS: Record<PlotMessage['kind'], string> = { info: '\uF3CF', warning: '\uF3CE', error: '\uF3D0' };

const openHeight = () => (typeof window === 'undefined' ? OPEN_HEIGHT : Math.min(OPEN_HEIGHT, Math.max(LEAST_HEIGHT, (window.screen?.availHeight || OPEN_HEIGHT) - 40)));

/** the graph's width before it has been measured */

const DEFAULT_GRAPH_W = 560;
/** the graph's height before it has been measured, and its least */
const DEFAULT_GRAPH_H = 320;
const LOG_MIN_HZ = 10;

/** A curve's file name: its name, with what a file system refuses turned to hyphens */
export function curveFileName(name: string): string {
  const clean = name.replace(/[\\/:*?"<>|]/g, '-').trim();
  return `${clean || 'spectrum'}.txt`;
}

/** `name`, or "name (2).txt" and on when it is taken; records it as taken */
function uniqueFileName(name: string, taken: Set<string>): string {
  let out = name;
  for (let n = 2; taken.has(out.toLowerCase()); n++) out = name.replace(/\.txt$/, ` (${n}).txt`);
  taken.add(out.toLowerCase());
  return out;
}

function readFileText(file: File): Promise<string> {
  return new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => resolve('');
    reader.readAsText(file);
  });
}

/** A correlation's level-axis label: short, with no float noise */
function formatLevelTick(v: number): string {
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toPrecision(3)}M`;
  if (a >= 1e3) return `${+(v / 1e3).toPrecision(3)}k`;
  return `${+v.toPrecision(3)}`;
}

export function tracksLabel(tracks: PlotSpectrumTrack[]): string {
  if (tracks.length === 0) return 'No track';
  if (tracks.length === 1) return tracks[0].name;
  return `${tracks.length} tracks`;
}

/** Whether a #rrggbb colour is light (relative luminance over a half). */
function isLightHex(hex: string): boolean {
  const m = /^#?([0-9a-f]{6})/i.exec(hex);
  if (!m) return true;
  const n = parseInt(m[1], 16);
  const lin = (c: number) => { const v = c / 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255) > 0.5;
}

export function PlotSpectrumWindow({ isOpen, onClose, os, selection, readRegion, selectionHasAudio, osWindow = true }: PlotSpectrumWindowProps) {
  const [popupBlocked, setPopupBlocked] = React.useState(false);
  const { theme } = useTheme();
  const [plots, setPlots] = React.useState<Plot[]>([]);
  const [focusedId, setFocusedId] = React.useState<number | null>(null);
  // the rows picked beside the selected curve (multi-select, 2026-12-28)
  const [picked, setPicked] = React.useState<Set<number>>(new Set());
  // THE SETTINGS ARE REMEMBERED BETWEEN SESSIONS (2026-12-08, the spec's
  // AC15): size, window function, axis and grid lines live in the
  // preferences, Audacity 3's defaults until changed (size 1,024 — it was
  // 2,048 — Hann, log, grid lines on: "grid lines should be on by default",
  // 2026-11-17)
  const { preferences, updatePreference } = usePreferences();
  const settings = readSettings(preferences.plotSpectrumSettings);
  const { linear, grid, windowFn, size } = settings;
  const setSettings = (change: Partial<PlotSpectrumSettings>) => updatePreference('plotSpectrumSettings', { ...settings, ...change });
  const setLinear = (on: boolean) => setSettings({ linear: on });
  const setGrid = (on: boolean) => setSettings({ grid: on });
  // THE MESSAGE AREA (2026-12-28, the spec's one way to show messages in
  // Plot Spectrum — AC18's stretched-clip warning, AC21's import errors —
  // and the other messages it asks for: AC16's sample rates, AC17's long
  // selection; "yes, build the message area"): one strip under the
  // selection bar, an info, a warning or an error, never a blocking dialog.
  // It STAYS UNTIL THE USER'S NEXT ACTION (AC21): a press anywhere in the
  // window but the strip, a new plot, an import or a settings change clears
  // it; its × too. Announced when it appears (section 11): an error is
  // role="alert", the rest role="status"
  const [message, setMessage] = React.useState<PlotMessage | null>(null);
  const setWindowFn = (fn: WindowFunctionId) => { setMessage(null); setSettings({ windowFn: fn }); };
  // the next action: a press anywhere in the window but the message itself
  // (captured, so a portalled menu or dropdown list counts too)
  const clearOnPress = (e: React.PointerEvent) => {
    if (message && !(e.target as Element).closest?.('[data-plot-message]')) setMessage(null);
  };
  const setSize = (n: number) => { setMessage(null); setSettings({ size: n }); };
  const algorithm = settings.algorithm;
  const setAlgorithm = (a: SpectrumAlgorithmId) => { setMessage(null); setSettings({ algorithm: a }); };

  // THE PRESET BAR (2026-12-28, AC23): the effects' EffectHeader, its power
  // toggle left out. The dropdown names the preset the settings match — the
  // one last picked or saved when it still matches, else the first that does
  // — and reads "Custom settings" when none does; picking one applies it
  // (every unlocked curve re-plots, as any settings change does). Undo puts
  // back the settings a pick replaced; Save stores the current settings
  // under a name (a taken name is replaced); Delete removes the user preset
  // shown; ⋯ holds Save, Rename and Delete. Kept in the preferences, so they
  // last between sessions; the default cannot be changed or deleted.
  const userPresets = React.useMemo(
    () => (preferences.plotSpectrumPresets ?? []).map((p) => ({ name: p.name, settings: presetSettingsOf(readSettings(p.settings)) })),
    [preferences.plotSpectrumPresets],
  );
  const allPresets = [{ name: DEFAULT_PRESET_NAME, settings: presetSettingsOf(DEFAULT_SETTINGS) }, ...userPresets];
  const currentPreset = presetSettingsOf(settings);
  const [chosenPreset, setChosenPreset] = React.useState<string | null>(null);
  const shownPreset = (chosenPreset !== null && allPresets.find((p) => p.name === chosenPreset && samePresetSettings(p.settings, currentPreset)))
    || allPresets.find((p) => samePresetSettings(p.settings, currentPreset))
    || null;
  const shownIsUser = shownPreset !== null && shownPreset.name !== DEFAULT_PRESET_NAME;
  const [beforePreset, setBeforePreset] = React.useState<PresetSettings | null>(null);
  const [presetDialog, setPresetDialog] = React.useState<{ mode: 'save' | 'rename' } | null>(null);
  const [presetMenu, setPresetMenu] = React.useState<{ x: number; y: number; doc: Document } | null>(null);
  const storePresets = (list: { name: string; settings: PresetSettings }[]) =>
    updatePreference('plotSpectrumPresets', list.map((p) => ({ name: p.name, settings: { ...p.settings } })));
  const applyPreset = (name: string) => {
    const preset = allPresets.find((p) => p.name === name);
    if (!preset) return;
    if (!samePresetSettings(preset.settings, currentPreset)) {
      setBeforePreset(currentPreset);
      setSettings(preset.settings);
    }
    setChosenPreset(name);
  };
  const undoPreset = () => {
    if (!beforePreset) return;
    setSettings(beforePreset);
    setBeforePreset(null);
    setChosenPreset(null);
  };
  const savePreset = (name: string) => {
    const taken = userPresets.findIndex((p) => p.name.toLowerCase() === name.toLowerCase());
    const entry = { name, settings: currentPreset };
    storePresets(taken >= 0 ? userPresets.map((p, i) => (i === taken ? entry : p)) : [...userPresets, entry]);
    setChosenPreset(name);
  };
  const renamePreset = (name: string) => {
    if (!shownIsUser) return;
    storePresets(userPresets.map((p) => (p.name === shownPreset!.name ? { ...p, name } : p)));
    setChosenPreset(name);
  };
  const deletePreset = () => {
    if (!shownIsUser) return;
    storePresets(userPresets.filter((p) => p.name !== shownPreset!.name));
    setChosenPreset(null);
  };
  // THE FOUR CORRELATIONS (2026-12-08, the spec's AC4) are drawn over LAG,
  // in seconds, on a linear axis, and a plain (not dB) level fitted to the
  // curves, as Audacity 3 draws them; the log/linear choice is a spectrum's
  const correlation = isCorrelation(algorithm);
  const axisLinear = correlation || linear;
  // the curves on the graph: every plot whose eye is open — and an imported
  // curve only under the algorithm it was made with (it cannot be re-plotted)
  const offGraph = (p: Plot) => !!p.imported && p.imported.algorithm !== algorithm;
  // CURVES ARE COMPARED WITH THE SPECTRUM ALGORITHM ONLY (2026-12-28, the
  // spec's AC28 / AC29 — "With an autocorrelation or Cepstrum algorithm, the
  // graph shows one curve at a time, as in Audacity 3" — "so then to match
  // the spec, when we change to anything other than spectrum we lose the
  // ability to compare on the graph... sound good?"): under another
  // algorithm the graph draws the SELECTED curve alone, a click on a row
  // swaps which; the eye and the lock rest (greyed), nothing is thrown away,
  // and back on Spectrum every curve, eye and lock is as it was. A locked
  // curve shown alone keeps its locked size and window
  const comparing = algorithm === 'spectrum';
  const candidates = plots.filter((p) => !offGraph(p) && (!comparing || !p.hidden));
  // ONE CURVE IS ALWAYS SELECTED (2026-12-03, "I also think that one item
  // must always be selected"): the one the readout reads, its row lit, its
  // line on top and a little thicker. The readout always followed a curve —
  // the newest, silently, when none was picked — and now the table says
  // which. THE OTHERS ARE NOT DIMMED (they were, while a curve was focused):
  // with one always selected they would always be faint, and the window is
  // for comparing; the row's eye is what isolates a curve. Only a table
  // with nothing on the graph has no selected curve.
  const selected = candidates.find((p) => p.id === focusedId) ?? candidates[candidates.length - 1];
  const selectedId = selected?.id ?? null;
  // the lit rows: the picked ones (never empty of the selected curve), else the selected curve alone
  const pickedRows = new Set(plots.filter((p) => picked.has(p.id)).map((p) => p.id));
  if (pickedRows.size === 0 && selectedId !== null) pickedRows.add(selectedId);
  const shown = comparing ? candidates : selected ? [selected] : [];
  /** who takes the selection when `id` leaves the graph: the next row on it, else the one before */
  const heirOf = (id: number): number | null => {
    const i = candidates.findIndex((p) => p.id === id);
    return (candidates[i + 1] ?? candidates[i - 1])?.id ?? null;
  };
  // what the dB axis shows: all 144 dB down from the loudest curve, until it is zoomed
  const [dbView, setDbView] = React.useState<DbView>({ top: null, range: DB_RANGES[DEFAULT_RANGE_INDEX] });
  const [dbAxisEl, setDbAxisEl] = React.useState<HTMLDivElement | null>(null);
  // the graph's own top, for the wheel's handler (worked out below, each render)
  const ownTopRef = React.useRef(0);
  // where the cursor is: the pointer's place, or the KEYBOARD's (`key`),
  // which sits on the line and carries the line's level (`db`) so a level
  // out of the view is still read true
  const [hover, setHover] = React.useState<{ x: number; y: number; key?: boolean; db?: number } | null>(null);
  // the keyboard cursor's column, null while it is not on the graph
  const keyXRef = React.useRef<number | null>(null);
  // THE GRAPH'S REAL WIDTH: the curve is drawn a column per pixel and the
  // frequency grid is chosen for it, so a wider window shows more
  const [graphW, setGraphW] = React.useState(DEFAULT_GRAPH_W);
  // …and its real HEIGHT: it takes the window's spare height (2026-11-16,
  // "make the graph a bit taller" — the table fits its rows instead)
  const [graphH, setGraphH] = React.useState(DEFAULT_GRAPH_H);
  const [graphEl, setGraphEl] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    if (!graphEl) return;
    const measure = () => {
      const w = Math.round(graphEl.clientWidth);
      const h = Math.round(graphEl.clientHeight);
      if (w > 0) setGraphW(w);
      if (h > 0) setGraphH(h);
    };
    measure();
    const RO = graphEl.ownerDocument.defaultView?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    if (!RO) return;
    const ro = new RO(measure);
    ro.observe(graphEl);
    return () => ro.disconnect();
  }, [graphEl]);
  // THE CONTENT'S WIDTH, for the tier
  const [rootEl, setRootEl] = React.useState<HTMLDivElement | null>(null);
  const [tier, setTier] = React.useState<PlotWidthTier>('wide');
  // THE SETTINGS ARE ONE ROW UNTIL THEY CANNOT BE (2026-12-29, "I don't want
  // this layout" — the medium tier's two-row grid, Size under Algorithm and
  // the buttons floating between the rows): one row while the content is
  // SETTINGS_ROW_MIN wide, the dropdowns giving way; under it, stacked, each
  // a row of its own with the buttons under them
  const [settingsStacked, setSettingsStacked] = React.useState(false);
  React.useEffect(() => {
    if (!rootEl) return;
    const measure = () => {
      const w = Math.round(rootEl.clientWidth);
      setTier(widthTier(w));
      setSettingsStacked(w > 0 && w < SETTINGS_ROW_MIN);
    };
    measure();
    const RO = rootEl.ownerDocument.defaultView?.ResizeObserver ?? (typeof ResizeObserver !== 'undefined' ? ResizeObserver : null);
    if (!RO) return;
    const ro = new RO(measure);
    ro.observe(rootEl);
    return () => ro.disconnect();
  }, [rootEl]);
  const showTimes = tier === 'wide';
  const showDuration = tier !== 'narrow';
  const tableColumns = PLOT_TABLE_COLUMNS
    .filter((c) => (showTimes || (c.name !== 'Start time' && c.name !== 'Finish time')) && (showDuration || c.name !== 'Duration'));
  const columnWidth = (name: string) => tableColumns.find((c) => c.name === name)?.width;
  const nextId = React.useRef(1);
  // the row's ⋯ menu: which plot, where, and in which document (the OS
  // window's menu must stay in its window — ContextMenu.portalTo)
  const tableTip = useHoverTip();
  const [colourMenu, setColourMenu] = React.useState<{ id: number; x: number; y: number; doc: Document } | null>(null);
  // the tool row's ⋯ menu
  const [moreMenu, setMoreMenu] = React.useState<{ x: number; y: number; doc: Document } | null>(null);

  // THE PLOT'S COLOUR IS THE TRACK'S (2026-11-17, "the plot color [should]
  // match the track color"): a palette name resolved to its clip-header
  // hex — the vivid pastels read on the dark graph
  const clipHex: Record<string, string> = {
    blue: theme.audio.clip.blue.header,
    violet: theme.audio.clip.violet.header,
    magenta: theme.audio.clip.magenta.header,
    teal: theme.audio.clip.teal.header,
    cyan: theme.audio.clip.cyan.header,
    green: theme.audio.clip.green.header,
    orange: theme.audio.clip.orange.header,
    red: theme.audio.clip.red.header,
    yellow: theme.audio.clip.yellow.header,
  };

  // A curve's size and window function: its own while LOCKED, else the window's
  const sizeOf = (p: Plot) => p.locked?.size ?? size;
  const windowFnOf = (p: Plot) => p.locked?.windowFn ?? windowFn;
  // Every curve re-plotted with ITS settings — the window's, or its locked
  // ones. A curve whose inputs did not change keeps its spectrum (a locked
  // curve is not recomputed when the window's settings change)
  const spectrumCache = React.useRef(new Map<number, { samples?: Float32Array; size: number; windowFn: WindowFunctionId; algorithm: SpectrumAlgorithmId; spectrum: Spectrum }>());
  const spectra = React.useMemo(() => {
    const map = new Map<number, Spectrum>();
    const cache = spectrumCache.current;
    const next = new Map<number, { samples?: Float32Array; size: number; windowFn: WindowFunctionId; algorithm: SpectrumAlgorithmId; spectrum: Spectrum }>();
    for (const p of plots) {
      if (p.imported) { map.set(p.id, p.imported.spectrum); continue; }
      const pSize = p.locked?.size ?? size;
      const pFn = p.locked?.windowFn ?? windowFn;
      const hit = cache.get(p.id);
      const spectrum = hit && hit.samples === p.samples && hit.size === pSize && hit.windowFn === pFn && hit.algorithm === algorithm
        ? hit.spectrum
        : computeAnalysis(p.samples!, p.sampleRate, pSize, pFn, algorithm);
      next.set(p.id, { samples: p.samples, size: pSize, windowFn: pFn, algorithm, spectrum });
      map.set(p.id, spectrum);
    }
    spectrumCache.current = next;
    return map;
  }, [plots, size, windowFn, algorithm]);


  // a reading under way: Plot selection is dimmed, so one press makes one curve
  const [reading, setReading] = React.useState(false);
  // ONE CURVE PER TRACK (2026-12-09, "I think I'd rather have them added
  // as separate curves" — reversing the 2026-12-08 sum, the spec's AC16): a
  // selection across tracks is read a track at a time, each a curve in its
  // own colour at its own sample rate, so tracks are compared side by side.
  // The tool row's ⋯ "Mix selected tracks into one curve" (`mixTracks`,
  // remembered) sums them into one as before — Audacity 3's behaviour.
  const sourcesOf = (sel: PlotSpectrumSource): PlotSpectrumSource[] => (
    settings.mixTracks || sel.tracks.length <= 1
      ? [sel]
      : sel.tracks.map((t) => ({ startTime: sel.startTime, endTime: sel.endTime, tracks: [t] }))
  );
  const plotSelection = async () => {
    if (!selection || reading || selectionHasAudio === false) return;
    setMessage(null);
    const sources = sourcesOf(selection);
    // read every source first, so one press adds its curves together
    const readings: { source: PlotSpectrumSource; region: RegionReading | null }[] = [];
    let waiting = false;
    for (const source of sources) {
      const pending = readRegion(source.tracks.map((t) => t.id), source.startTime, source.endTime);
      if (pending instanceof Promise) {
        if (!waiting) { waiting = true; setReading(true); }
        readings.push({ source, region: await pending.catch(() => null) });
      } else {
        readings.push({ source, region: pending });
      }
    }
    if (waiting) setReading(false);
    const notes: string[] = [];
    let error: string | null = null;
    // ONE SAMPLE RATE within a curve (the spec's AC16, Audacity 3's rule):
    // sources of different rates are not summed into one — mixing only
    const mixed = readings.filter((r) => r.region?.rates && new Set(r.region.rates).size > 1);
    if (mixed.length > 0) error = 'To plot the spectrum, all selected tracks must have the same sample rate';
    const silent = readings.filter((r) => !r.region || !r.region.samples.some((v) => v !== 0));
    const usable = readings.filter((r) => !mixed.includes(r) && !silent.includes(r));
    if (usable.length === 0) {
      setMessage({ kind: 'error', text: error ?? 'No audio in the selection to plot' });
      return;
    }
    if (silent.length > 0) notes.push(`No audio on ${silent.map((r) => tracksLabel(r.source.tracks)).join(', ')}`);
    // STRETCHED OR PITCH-SHIFTED CLIPS (2026-12-28, the spec's AC18): read
    // from their original audio, never rendered and never refused — the
    // window says so, and says what it means (the spec's design point): the
    // frequencies and notes are the original's, not what is heard
    if (usable.some((r) => r.region!.altered)) notes.push(STRETCHED_WARNING);
    const added: Plot[] = [];
    for (const { source, region } of usable) {
      // TOO LONG: the start is analysed, and the window says so (AC17, Audacity 3's message)
      const cut = region!.samples.length > MAX_ANALYSED_SAMPLES;
      const samples = cut ? region!.samples.slice(0, MAX_ANALYSED_SAMPLES) : region!.samples;
      if (cut && !notes.some((n) => n.startsWith('Too much'))) notes.push(`Too much audio was selected. Only the first ${(MAX_ANALYSED_SAMPLES / region!.sampleRate).toFixed(1)} seconds will be analysed`);
      added.push({ id: nextId.current++, name: '', colour: '', source, samples, sampleRate: region!.sampleRate });
    }
    // a refusal beside curves that did plot is still an error; the rest warn
    if (error) setMessage({ kind: 'error', text: [error, ...notes].join('. ') });
    // the stretched-clip note is INFORMATION, not a fault (2026-12-29, "It's
    // still angry red"): blue on its own, a warning only beside a real one
    else if (notes.length > 0) setMessage({ kind: notes.every((n) => n === STRETCHED_WARNING) ? 'info' : 'warning', text: notes.join('. ') });
    // each curve wears its track's colour; the fixed set stands in for a track
    // without one, and the row's ⋯ menu changes it either way (the range read,
    // not the selection now: it may have moved while a render ran)
    setPlots((ps) => {
      const used = new Set(ps.map((p) => p.colour));
      return [...ps, ...added.map((p) => {
        const colour = clipHex[p.source!.tracks[0]?.color ?? '']
          ?? PLOT_COLOURS.find((c) => !used.has(c))
          ?? PLOT_COLOURS[(p.id - 1) % PLOT_COLOURS.length];
        used.add(colour);
        return { ...p, name: `Curve ${p.id}`, colour };
      })];
    });
    // the last new curve takes the selection
    setFocusedId(added[added.length - 1].id);
  };

  // A ROW'S DUPLICATE (2026-12-28, "Can we get a duplicate action for each
  // row?"): an exact copy — the same audio or imported levels, the same lock
  // — right below the original, in a colour no other curve wears (the
  // palette's, then the fixed set) so the two can be told apart; it takes
  // the selection, as a new curve does. With the lock, the way to compare
  // settings: duplicate, lock one, change the settings
  const duplicatePlot = (id: number) => {
    const original = plots.find((p) => p.id === id);
    if (!original) return;
    const copyId = nextId.current++;
    const used = new Set(plots.map((p) => p.colour));
    const colour = PLOT_COLOUR_CHOICES.map((c) => clipHex[c]).find((c) => c && !used.has(c))
      ?? PLOT_COLOURS.find((c) => !used.has(c))
      ?? original.colour;
    const copy: Plot = {
      ...original,
      id: copyId,
      name: original.imported ? `${original.name} copy` : `Curve ${copyId}`,
      colour,
      hidden: false,
    };
    setPlots((ps) => {
      const i = ps.findIndex((p) => p.id === id);
      return [...ps.slice(0, i + 1), copy, ...ps.slice(i + 1)];
    });
    if (!offGraph(copy)) setFocusedId(copyId);
  };
  // SEVERAL ROWS (2026-12-28, "allow me to multiselect table rows so I can
  // quickly remove multiple rows"): ⌘ / Ctrl-click adds or takes a row away,
  // Shift-click takes the run from the selected curve, ⌘A in the table takes
  // them all; Delete, or Remove / Export in a picked row's ⋯, acts on every
  // picked row. The curve clicked last stays THE selected one — the one the
  // readout reads and is drawn on top; a hidden curve can be picked (to be
  // removed) without becoming it. A plain click picks one again.
  const removePlots = (ids: number[]) => {
    const gone = new Set(ids);
    if (selectedId !== null && gone.has(selectedId)) {
      const lastGone = Math.max(...candidates.map((p, i) => (gone.has(p.id) ? i : -1)));
      const remaining = candidates.filter((p) => !gone.has(p.id));
      const heir = candidates.slice(lastGone + 1).find((p) => !gone.has(p.id)) ?? remaining[remaining.length - 1];
      setFocusedId(heir?.id ?? null);
    }
    setPicked(new Set());
    setPlots((ps) => ps.filter((p) => !gone.has(p.id)));
  };

  // THE ROW'S EYE (2026-12-03, "show/hide would be really nice on the curve
  // table entries"): a hidden curve is off the graph and its legend, and
  // stays in the table and the axes, and can still be exported — the axes hold still, so two
  // curves are compared by flicking one off and on. Hiding the selected
  // curve hands the selection to the next row; a hidden curve cannot be
  // selected, and shown again it does not take the selection back.
  const togglePlotHidden = (id: number) => {
    const hiding = !plots.find((p) => p.id === id)?.hidden;
    setPlots((ps) => ps.map((p) => (p.id === id ? { ...p, hidden: hiding } : p)));
    if (hiding && selectedId === id) setFocusedId(heirOf(id));
  };
  // LOCK A CURVE'S SETTINGS (AC28): it keeps the size and window function it
  // has now; unlocking re-plots it with the window's. To compare settings:
  // lock a curve, change the settings, plot the same selection again
  const togglePlotLocked = (id: number) => {
    setPlots((ps) => ps.map((p) => (p.id !== id || p.imported ? p : { ...p, locked: p.locked ? undefined : { size, windowFn } })));
  };
  /** the settings a locked curve's label shows: "2,048 · Hann" */
  const lockedLabel = (p: Plot) => {
    const s = p.locked ?? (p.imported?.size !== undefined && p.imported.windowFn ? { size: p.imported.size, windowFn: p.imported.windowFn } : null);
    if (!s) return null;
    return `${s.size.toLocaleString('en-US')} · ${WINDOW_FUNCTIONS.find((w) => w.id === s.windowFn)?.label ?? s.windowFn}`;
  };
  const selectable = (p: Plot) => !((comparing && p.hidden) || offGraph(p));
  const focusPlot = (p: Plot) => {
    setPicked(new Set());
    if (!selectable(p)) return;
    setFocusedId(p.id);
  };
  /** ⌘ / Ctrl-click: the row in or out of the picked rows */
  const togglePicked = (p: Plot) => {
    const next = new Set(pickedRows);
    if (next.has(p.id)) {
      next.delete(p.id);
      if (p.id === selectedId) {
        const other = plots.find((q) => next.has(q.id) && selectable(q));
        if (other) setFocusedId(other.id);
      }
    } else {
      next.add(p.id);
      if (selectable(p)) setFocusedId(p.id);
    }
    setPicked(next);
  };
  /** Shift-click: the run of rows from the selected curve to this one */
  const pickRange = (p: Plot) => {
    const from = plots.findIndex((q) => q.id === (selectedId ?? p.id));
    const to = plots.findIndex((q) => q.id === p.id);
    const [a, b] = from <= to ? [from, to] : [to, from];
    setPicked(new Set(plots.slice(a, b + 1).map((q) => q.id)));
  };
  /** the rows an action on `id` takes: every picked row when it is one of them */
  const actionRows = (id: number) => (pickedRows.has(id) && pickedRows.size > 1 ? plots.filter((p) => pickedRows.has(p.id)) : plots.filter((p) => p.id === id));

  const setPlotColour = (id: number, colour: string) => {
    setPlots((ps) => ps.map((p) => (p.id === id ? { ...p, colour } : p)));
  };

  // OPENING WITH A SELECTION PLOTS IT (2026-11-17, "when I have a
  // selection and I use Analyze -> Plot spectrum, it should plot the
  // selection I have"): the menu lands on a drawn curve, not an empty
  // graph; the Plot selection button stays the door for further curves.
  // The window keeps its state across close (it renders null, mounted),
  // so a reopen with a range already plotted adds no duplicate curve.
  const autoPlotArmedRef = React.useRef(true);
  React.useEffect(() => {
    if (!isOpen) {
      autoPlotArmedRef.current = true;
      return;
    }
    if (!autoPlotArmedRef.current) return;
    autoPlotArmedRef.current = false;
    // a selection known to hold no audio is not plotted: the bar says so
    if (!selection || selectionHasAudio === false) return;
    // every curve the selection would make is already there
    const already = sourcesOf(selection).every((src) => plots.some((p) => p.source !== null
      && p.source.startTime === src.startTime
      && p.source.endTime === src.endTime
      && p.source.tracks.length === src.tracks.length
      && p.source.tracks.every((t, i) => t.id === src.tracks[i].id)));
    if (!already) void plotSelection();
    // Only the open/close edge arms it — the selection is read at open
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // EXPORT SAVES EACH VISIBLE CURVE AS ITS OWN FILE (2026-12-08, the
  // spec's AC14, then "perhaps the export button only exports visible
  // curves?"): one curve to a file, in Audacity 3.7.9's text format — so a
  // file is one curve that Import brings back — with the settings it was
  // plotted with in '#' lines above the table (utils/spectrumFile.ts), named
  // after the curve. A curve hidden by its eye is left out, and with every
  // curve hidden Export is dimmed. It wrote every curve into one CSV until then.
  // A ROW'S EXPORT saves that curve alone (the v2 design's row action, 2026-12-09)
  const exportPlots = (list: Plot[]) => {
    const taken = new Set<string>();
    const names: string[] = [];
    for (const p of list) {
      const spectrum = spectra.get(p.id)!;
      const meta: SpectrumFileMeta = p.imported
        ? {
          sampleRate: p.sampleRate,
          algorithm: p.imported.algorithm,
          size: p.imported.size ?? 2 * (spectrum.db.length - (isCorrelation(p.imported.algorithm) ? 0 : 1)),
          windowFn: p.imported.windowFn,
          linear,
          track: p.imported.track,
          startTime: p.imported.startTime,
          endTime: p.imported.endTime,
        }
        : {
          sampleRate: p.sampleRate,
          algorithm,
          size: sizeOf(p),
          windowFn: windowFnOf(p),
          linear,
          track: p.source!.tracks.map((t) => t.name).join(', '),
          startTime: p.source!.startTime,
          endTime: p.source!.endTime,
        };
      const name = uniqueFileName(curveFileName(p.name), taken);
      names.push(name);
      downloadBlob(new Blob([spectrumExportText(spectrum, meta)], { type: 'text/plain' }), name);
    }
    if (names.length === 0) return;
    toast.success(
      names.length === 1 ? 'Spectrum exported' : 'Spectra exported',
      names.length === 1 ? `Downloads/${names[0]}` : `Downloads/${names[0]} and ${names.length - 1} more`,
    );
  };
  const exportVisible = () => exportPlots(shown);

  // IMPORT BRINGS CURVES BACK (2026-12-08, the spec's "save a spectrum and
  // compare it later" row): each file chosen — several at once, so a set
  // Export saved comes back together — a file Export wrote or a plain
  // Audacity 3 one, becomes a curve in the table, named after the file; the
  // last is selected. Its levels are fixed — there is no audio to re-plot —
  // so the WINDOW TAKES THE FILE'S SETTINGS (size, function, axis; the first
  // file that names any), so what is plotted next compares fairly with it,
  // and the bar says so. A file that cannot be read is named in the bar and
  // the others still come in.
  const importInputRef = React.useRef<HTMLInputElement>(null);
  const importFiles = async (files: File[]) => {
    setMessage(null);
    const texts = await Promise.all(files.map(readFileText));
    const used = new Set(plots.map((p) => p.colour));
    const added: Plot[] = [];
    let error: string | null = null;
    let change: SpectrumFileRead['settings'] | null = null;
    texts.forEach((text, i) => {
      const read = parseSpectrumFile(text);
      if ('error' in read) {
        error ??= files.length > 1 ? `${files[i].name}: ${read.error}` : read.error;
        return;
      }
      if (!change && Object.keys(read.settings).length > 0) change = read.settings;
      const id = nextId.current++;
      const colour = PLOT_COLOURS.find((c) => !used.has(c)) ?? PLOT_COLOURS[(id - 1) % PLOT_COLOURS.length];
      used.add(colour);
      added.push({
        id,
        name: files[i].name.replace(/\.[^.]+$/, '') || `Curve ${id}`,
        colour,
        source: null,
        sampleRate: read.sampleRate,
        imported: { spectrum: read.spectrum, algorithm: read.settings.algorithm ?? 'spectrum', size: read.settings.size, windowFn: read.settings.windowFn, track: read.track, startTime: read.startTime, endTime: read.endTime },
      });
    });
    if (added.length > 0) {
      setPlots((ps) => [...ps, ...added]);
      setFocusedId(added[added.length - 1].id);
    }
    // the bar names only what changed
    const c: SpectrumFileRead['settings'] = change ?? {};
    const parts = [
      c.algorithm !== undefined && c.algorithm !== algorithm && SPECTRUM_ALGORITHMS.find((a) => a.id === c.algorithm)?.label,
      c.windowFn !== undefined && c.windowFn !== windowFn && WINDOW_FUNCTIONS.find((w) => w.id === c.windowFn)?.label,
      c.size !== undefined && c.size !== size && `size ${c.size}`,
      c.linear !== undefined && c.linear !== linear && (c.linear ? 'linear frequency' : 'log frequency'),
    ].filter(Boolean);
    if (parts.length > 0) setSettings(c);
    if (error) setMessage({ kind: 'error', text: error });
    else if (parts.length > 0) setMessage({ kind: 'info', text: `Settings set to the file's: ${parts.join(', ')}` });
  };

  // ── axes ──
  const nyquist = plots.length > 0 ? Math.max(...plots.map((p) => p.sampleRate / 2)) : 22050;
  // a correlation's axis: lag 0 to the longest lag drawn
  const graphCurves = shown.map((p) => spectra.get(p.id)!);
  const lagMax = graphCurves.length > 0
    ? Math.max(...graphCurves.map((c) => (c.db.length - 1) * c.binHz))
    : (size / 2 - 1) / 44100;
  const correlationRef = React.useRef(correlation);
  correlationRef.current = correlation;
  // the stretch of each axis that shows: all of it, until a scroll or a
  // pinch over the graph zooms in (useSpectrumZoom)
  const dbPanFrom = React.useRef(dbView);
  const { fMin, fMax, zoomed, closest, zoomFrequency, span, scrollFrequency, resetZoom } = useSpectrumZoom({
    graphEl,
    dbAxisEl,
    full: correlation ? { min: 0, max: lagMax } : { min: linear ? 0 : LOG_MIN_HZ, max: nyquist },
    linear: axisLinear,
    widthPx: graphW,
    heightPx: graphH,
    // a correlation's level fits its curves: nothing to zoom or move
    onDbZoom: (anchor, factor) => { if (!correlationRef.current) setDbView((v) => zoomDbView(v, ownTopRef.current, anchor, factor)); },
    onDbReset: () => setDbView({ top: null, range: DB_RANGES[DEFAULT_RANGE_INDEX] }),
    onDbPanStart: () => { dbPanFrom.current = dbView; },
    onDbPan: (by) => { if (!correlationRef.current) setDbView(panDbView(dbPanFrom.current, ownTopRef.current, by)); },
  });
  const hzToX = (hz: number) => frequencyToAxis(hz, { min: fMin, max: fMax }, axisLinear) * graphW;
  const xToHz = (x: number) => axisToFrequency(x / graphW, { min: fMin, max: fMax }, axisLinear);
  // A CORRELATION'S LEVEL is fitted to the curves on the graph, as Audacity 3
  // fits it: every lag of an autocorrelation (lag 0 the highest), a
  // cepstrum's leaving out four at each end
  let fitMin = 0;
  let fitMax = 1;
  if (correlation && graphCurves.length > 0) {
    const ignore = algorithm === 'cepstrum' ? 4 : 0;
    fitMin = Infinity;
    fitMax = -Infinity;
    for (const c of graphCurves) {
      for (let k = ignore; k < c.db.length - ignore; k++) {
        if (c.db[k] < fitMin) fitMin = c.db[k];
        if (c.db[k] > fitMax) fitMax = c.db[k];
      }
    }
    if (!(fitMax > fitMin)) { fitMin -= 1; fitMax += 1; }
  }
  const range = correlation ? fitMax - fitMin : dbView.range;
  // the top follows the loudest curve, rounded up to 6 dB — unless the dB
  // axis was zoomed somewhere lower (Option + scroll, or a scroll over the
  // dB scale), which holds it until the view is back at the top
  const peak = Math.max(-150, ...[...spectra.values()].map((s) => Math.max(...s.db.subarray(1))));
  const ownTop = plots.length > 0 ? Math.min(12, Math.ceil(peak / 6) * 6) : 0;
  ownTopRef.current = ownTop;
  const dbTop = correlation ? fitMax : dbView.top === null ? ownTop : Math.min(ownTop, dbView.top);
  const dbToY = (db: number) => ((dbTop - db) / range) * graphH;
  // dB lines about 22px apart or more: denser as the graph gets taller
  const dbTicks = correlation ? linearTicks(fitMin, fitMax, graphH, 22) : dbAxisTicks(dbTop, range, graphH, dbView.top === null);
  // THE MAGNIFIERS ZOOM BOTH AXES (2026-12-03, "the zoom in/out buttons can we
  // make them both axes?"): the levels a step through the ranges, from wherever
  // the wheel left them, and the frequencies by half about the graph's middle;
  // each axis stops at its own limit and the button dims when both have
  const closerRange = correlation ? undefined : DB_RANGES.find((r) => r < range - 1e-6);
  const widerRange = correlation ? undefined : [...DB_RANGES].reverse().find((r) => r > range + 1e-6);
  const zoomIn = () => {
    if (closerRange !== undefined) setDbView((v) => rangeDbView(v, ownTop, closerRange));
    zoomFrequency(0.5);
  };
  const zoomOut = () => {
    if (widerRange !== undefined) setDbView((v) => rangeDbView(v, ownTopRef.current, widerRange));
    zoomFrequency(2);
  };
  // a graph that is not as it opened can be dragged about: it wears the hand
  const pannable = zoomed || (!correlation && (dbView.top !== null || range < DB_RANGES[DEFAULT_RANGE_INDEX]));
  // the levels wear a scrollbar once they are closer than the graph opens, or moved, with room left to scroll
  const levelsZoomed = !correlation && range < DB_MAX_RANGE && (dbView.top !== null || range < DB_RANGES[DEFAULT_RANGE_INDEX]);
  const { grid: hzGrid, labels: hzTicks } = correlation
    ? { grid: linearTicks(fMin, fMax, graphW, 28), labels: linearTicks(fMin, fMax, graphW, 64) }
    : frequencyTicks(fMin, fMax, linear, graphW);

  // one point per pixel column: the loudest bin that falls in it — the
  // readout reads the same, so it sits ON the drawn line, at the peak's
  // own frequency
  const columnPeak = (spectrum: Spectrum, x: number): { hz: number; db: number; k: number } => {
    const lo = xToHz(x);
    const hi = xToHz(x + 1);
    // a spectrum leaves out DC; a correlation draws lag 0
    const k0 = Math.max(correlation ? 0 : 1, Math.floor(lo / spectrum.binHz));
    const k1 = Math.min(spectrum.db.length - 1, Math.ceil(hi / spectrum.binHz));
    if (k1 <= k0) return { hz: lo, db: spectrumDbAt(spectrum, lo), k: Math.round(lo / spectrum.binHz) };
    let best = k0;
    for (let k = k0 + 1; k <= k1; k++) if (spectrum.db[k] > spectrum.db[best]) best = k;
    return { hz: best * spectrum.binHz, db: spectrum.db[best], k: best };
  };
  const pathFor = (spectrum: Spectrum) => {
    let d = '';
    for (let x = 0; x <= graphW; x++) {
      const v = columnPeak(spectrum, x).db;
      const y = Math.min(graphH, Math.max(0, dbToY(v)));
      d += `${x === 0 ? 'M' : 'L'}${x},${y.toFixed(1)}`;
    }
    return d;
  };

  // the readout reads the selected curve
  const readoutPlot = selected;
  // WHERE AND HOW HIGH, as Audacity 3 reads them: a spectrum's frequency
  // (note) and level in dB; a correlation's LAG in seconds, the frequency it
  // stands for (1 / lag) and its note, and the plain value
  const placeText = (x: number) => {
    if (!correlation) return `${formatHz(x)} (${noteName(x)})`;
    if (!(x > 0)) return `${x.toFixed(4)} s`;
    return `${x.toFixed(4)} s (${Math.round(1 / x)} Hz, ${noteName(1 / x)})`;
  };
  const levelText = (v: number) => (correlation ? v.toFixed(3) : `${v.toFixed(1)} dB`);
  // TWO READINGS (2026-12-08, "we want both current cursor position and
  // peak value too (peak value is where the dot is that jumps to nearest
  // peak)" — from 2026-11-17 the Cursor alone, "remove the peak label"):
  // the CURSOR is the POINTER'S place on the graph — the frequency under it
  // and the level at its height; the PEAK is the summit the DOT is on — its
  // bin's frequency refined between bins (`refinePeak`, Audacity 3's) and
  // the level the dot sits at.
  const readoutSpectrum = readoutPlot ? spectra.get(readoutPlot.id)! : null;
  const cursorReading = hover && readoutSpectrum
    ? { hz: xToHz(hover.x), db: hover.db ?? dbTop - (hover.y / graphH) * range }
    : null;
  // THE DOT SNAPS TO THE NEAREST PEAK (2026-11-17, "the little circle
  // should snap to the nearest peak. It's how you designed it before" —
  // Audacity 3's peak search): from the pointer's column the dot
  // hill-climbs the drawn line to the local maximum, so it sits on the
  // summit nearest the cursor rather than wherever the line happens to be.
  // Flat steps are crossed (`climbToSummit`): zoomed in the line is a
  // staircase, and the dot rode under the pointer instead of snapping
  const nearestPeakAt = (spectrum: Spectrum, x0: number): { x: number; db: number; hz: number } => {
    const summit = climbToSummit((x) => columnPeak(spectrum, x).db, x0, graphW);
    return { x: summit.x, db: summit.value, hz: refinePeak(spectrum, columnPeak(spectrum, summit.x).k).hz };
  };
  const peakNear = hover && readoutSpectrum
    ? nearestPeakAt(readoutSpectrum, Math.floor(hover.x))
    : null;

  // THE GRAPH FROM THE KEYBOARD (2026-12-08, the spec's section 11: "Arrow
  // keys move the cursor across the graph", "the current cursor and peak
  // readouts are announced"): the graph is a SLIDER over frequency, a Tab
  // stop. ← → (and ↑ ↓, the slider's keys) move the cursor a hundredth of
  // the visible axis, Shift or Page Up / Down a tenth, Home / End to its
  // ends; the first press puts it in the middle. It sits ON the selected
  // curve's line, and the slider's VALUE TEXT is the two readings, which a
  // screen reader speaks as it moves. Leaving the graph takes it away.
  const moveKeyCursor = (x: number) => {
    if (!readoutSpectrum) return;
    const col = Math.max(0, Math.min(graphW - 1, Math.round(x)));
    keyXRef.current = col;
    const db = columnPeak(readoutSpectrum, col).db;
    setHover({ x: col, y: Math.max(0, Math.min(graphH, dbToY(db))), key: true, db });
  };
  const onGraphKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.metaKey || e.ctrlKey || e.altKey) return;
    const step = Math.max(1, Math.round(graphW / 100));
    const big = Math.max(step * 5, Math.round(graphW / 10));
    // where the last press left it — kept in a ref, so presses handled
    // before the window redraws each move on from the one before
    const from = keyXRef.current;
    const by = (d: number) => (from === null ? graphW / 2 : from + d);
    let to: number | null = null;
    switch (e.key) {
      case 'ArrowRight': case 'ArrowUp': to = by(e.shiftKey ? big : step); break;
      case 'ArrowLeft': case 'ArrowDown': to = by(e.shiftKey ? -big : -step); break;
      case 'PageUp': to = by(big); break;
      case 'PageDown': to = by(-big); break;
      case 'Home': to = 0; break;
      case 'End': to = graphW - 1; break;
      default: return;
    }
    e.preventDefault();
    e.stopPropagation();
    moveKeyCursor(to);
  };
  const readingText = (r: { hz: number; db: number }) => `${placeText(r.hz)}, ${levelText(r.db)}`;
  const graphValueText = !readoutPlot
    ? 'No spectrum plotted'
    : cursorReading && peakNear
      ? `${shown.length > 1 ? `${readoutPlot.name}: ` : ''}Cursor ${readingText(cursorReading)}. Peak ${readingText(peakNear)}`
      : 'Use the arrow keys to move the cursor';

  const drawOrder = [...shown].sort((a, b) => (a.id === selectedId ? 1 : 0) - (b.id === selectedId ? 1 : 0));

  // THE MESSAGE CARD'S COLOURS (2026-12-29, the Project recovery info card,
  // "light mode reference for info box"): on a light surface the kind's ramp
  // — 200 the fill, 600 the border, 900 the glyph; on a dark one ("The info
  // box can be friendly blue", its dark reference) the dark ramp's 100 fill
  // and 500 border (#2B364D / #3A5895 for info, measured), the glyph the
  // semantic icon — not the dark theme's saturated semantic tint and border
  const lightSurface = isLightHex(theme.background.surface.default);
  const cardColours = (hue: 'blue' | 'orange' | 'red', kind: 'info' | 'warning' | 'error') => (lightSurface
    ? { bg: colors[hue][200], border: colors[hue][600], icon: colors[hue][900] }
    : { bg: darkColors[hue][100], border: darkColors[hue][500], icon: theme.semantic[kind].icon });
  const card = { info: cardColours('blue', 'info'), warning: cardColours('orange', 'warning'), error: cardColours('red', 'error') };

  const style = {
    '--ps-text': theme.foreground.text.primary,
    '--ps-text-2': theme.foreground.text.secondary,
    '--ps-border': theme.border.default,
    '--ps-table-line': theme.background.table.row.border,
    '--ps-well': theme.background.surface.inset,
    '--ps-info-bg': card.info.bg,
    '--ps-info-icon': card.info.icon,
    '--ps-info-border': card.info.border,
    '--ps-warning-bg': card.warning.bg,
    '--ps-warning-icon': card.warning.icon,
    '--ps-warning-border': card.warning.border,
    '--ps-error-bg': card.error.bg,
    '--ps-error-icon': card.error.icon,
    '--ps-error-border': card.error.border,
    '--ps-input-bg': theme.background.control.input.idle,
    '--ps-input-border': theme.border.input.idle,
    '--ps-input-border-hover': theme.border.input.hover,
  } as React.CSSProperties;

  const footer = (
    <DialogFooter
      primaryText="Done"
      secondaryText="Export"
      onPrimaryClick={onClose}
      onSecondaryClick={exportVisible}
      secondaryDisabled={shown.length === 0}
    />
  );

  // THE SELECTION BAR IS A FULL-BLEED STRIP UNDER THE TITLE BAR, outside
  // the scroll (2026-11-16, "if it does need to scroll, the action bar at
  // the top should be a full bleed element and the graph can scroll
  // underneath"): the input and the main action never scroll away; the
  // in-app window puts it in the Dialog's header slot, the OS window
  // between its title bar and its body
  const presetBar = (
    <div className="plot-spectrum__presets" data-plot-presets onPointerDownCapture={clearOnPress}>
      <EffectHeader
        isDestructive
        presetName={shownPreset?.name ?? ''}
        presets={allPresets.map((p) => p.name)}
        presetPlaceholder="Custom settings"
        onPresetChange={applyPreset}
        onSavePreset={() => setPresetDialog({ mode: 'save' })}
        onUndo={undoPreset}
        canUndo={beforePreset !== null}
        onDeletePreset={deletePreset}
        canDelete={shownIsUser}
        onMoreOptions={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setPresetMenu({ x: r.left, y: r.bottom + 2, doc: e.currentTarget.ownerDocument });
        }}
      />
      {presetMenu && (() => {
        const close = () => setPresetMenu(null);
        return (
          <ContextMenu isOpen onClose={close} x={presetMenu.x} y={presetMenu.y} portalTo={presetMenu.doc.body} className="plot-spectrum__preset-menu">
            <ContextMenuItem label="Save preset…" onClick={() => setPresetDialog({ mode: 'save' })} onClose={close} />
            <ContextMenuItem label="Rename preset…" disabled={!shownIsUser} onClick={() => setPresetDialog({ mode: 'rename' })} onClose={close} />
            <ContextMenuItem label="Delete preset" disabled={!shownIsUser} onClick={deletePreset} onClose={close} />
          </ContextMenu>
        );
      })()}
      {presetDialog && (
        <PresetNameDialog
          mode={presetDialog.mode}
          initialName={shownIsUser ? shownPreset!.name : presetDialog.mode === 'save' ? `Preset ${userPresets.length + 1}` : ''}
          takenNames={userPresets.filter((p) => presetDialog.mode === 'save' || p.name !== shownPreset?.name).map((p) => p.name)}
          os={os}
          onCommit={(name) => {
            if (presetDialog.mode === 'save') savePreset(name);
            else renamePreset(name);
            setPresetDialog(null);
          }}
          onClose={() => setPresetDialog(null)}
        />
      )}
    </div>
  );

  const noAudio = selection !== null && selectionHasAudio === false;
  const selectionBar = (
      <div className="plot-spectrum__selection" data-plot-selection style={style} onPointerDownCapture={clearOnPress}>
          <span className="plot-spectrum__selection-label">Selection</span>
          {selection ? (
            <span className="plot-spectrum__selection-value">
              <strong>{tracksLabel(selection.tracks)}</strong>
              <span>{formatPlotTime(selection.startTime)} – {formatPlotTime(selection.endTime)}</span>
              <span className="plot-spectrum__selection-duration">{formatPlotDuration(selection.endTime - selection.startTime)}</span>
              {/* NO AUDIO, KNOWN BEFORE A PRESS (2026-12-28, "Can the selection
                  detect before hand whether it contains audio?" → "yes, build
                  the check and dim Plot spectrum"): the bar says so and the
                  button that would only fail is dimmed */}
              {noAudio && <span className="plot-spectrum__no-audio" data-plot-no-audio>No audio to plot</span>}
            </span>
          ) : (
            <span className="plot-spectrum__none">None — select some audio in the project</span>
          )}
          <span className="plot-spectrum__spacer" />
          <Button variant="secondary" size="small" disabled={!selection || noAudio || reading} onClick={() => { void plotSelection(); }}>Plot spectrum</Button>
      </div>
  );

  const messageArea = message && (
    <div
      className="plot-spectrum__message"
      data-plot-message={message.kind}
      role={message.kind === 'error' ? 'alert' : 'status'}
    >
      <span className="plot-spectrum__message-icon musescore-icon" aria-hidden>{MESSAGE_ICONS[message.kind]}</span>
      <span className="plot-spectrum__message-text">{message.text}</span>
      <button
        type="button"
        className="plot-spectrum__message-close"
        data-plot-message-close
        aria-label="Dismiss message"
        onClick={() => setMessage(null)}
      >
        <Icon name="close" size={16} />
      </button>
    </div>
  );

  const body = (
      <div className="plot-spectrum" data-plot-spectrum data-plot-width={tier} data-plot-settings={settingsStacked ? 'stack' : 'row'} ref={setRootEl} style={style} onPointerDownCapture={clearOnPress}>
        {/* THE MESSAGE IS A CARD IN THE BODY (2026-12-29, "I want the info
            strip to be contained so it matches what I showed you yesterday
            in project recovery"): the body's first item, inset by its
            padding, over the settings row */}
        {messageArea}
        <input
          ref={importInputRef}
          type="file"
          accept=".txt,.csv,text/plain"
          multiple
          hidden
          data-plot-import-input
          onChange={(e) => {
            const files = Array.from(e.currentTarget.files ?? []);
            e.currentTarget.value = '';
            if (files.length > 0) void importFiles(files);
          }}
        />
        {/* THE SETTINGS AND THE TOOLS SHARE ONE ROW, UNCONTAINED (2026-12-28,
            "bringing back the three dropdowns" → "perhaps they don't need to
            be contained. we're trying to save vertical height"): Algorithm ·
            Function · Size at the left, no well round them, the magnifiers,
            Import and ⋯ at the right. For an afternoon the three were one
            summary button opening them in a flyout; before that (the v2
            design, 2026-12-09) a well of their own above the tool row */}
        <div className="plot-spectrum__bar">
          <div className="plot-spectrum__settings">
            <label>
              <span>Algorithm</span>
              <Dropdown
                value={algorithm}
                options={SPECTRUM_ALGORITHMS.map((a) => ({ value: a.id, label: a.label, disabled: !a.built }))}
                onChange={(v) => setAlgorithm(v as SpectrumAlgorithmId)}
              />
            </label>
            <label>
              <span>Function</span>
              <Dropdown value={windowFn} options={WINDOW_FUNCTIONS.map((w) => ({ value: w.id, label: w.label }))} onChange={(v) => setWindowFn(v as WindowFunctionId)} />
            </label>
            <label>
              <span>Size</span>
              <Dropdown value={String(size)} options={SPECTRUM_SIZES.map((n) => ({ value: String(n), label: String(n) }))} onChange={(v) => setSize(Number(v))} />
            </label>
          </div>
          <span className="plot-spectrum__spacer" />
          <span className="plot-spectrum__bar-tools">
          <ToolButton icon="zoom-in" ariaLabel="Zoom in" onClick={zoomIn} disabled={closerRange === undefined && closest} />
          <ToolButton icon="zoom-out" ariaLabel="Zoom out" onClick={zoomOut} disabled={widerRange === undefined && !zoomed} />
          {/* IMPORT IS THE SPECTRUM'S ONLY (2026-12-28, "if any other algorithm
              is selected other than spectrum, we have to disable import
              because exported data won't have a header in the real build"):
              a correlation file says nothing of which of the four made it */}
          <ToolButton
            icon="import"
            ariaLabel="Import"
            data-plot-import
            disabled={algorithm !== 'spectrum'}
            title={algorithm !== 'spectrum' ? 'Import works with the Spectrum algorithm' : undefined}
            onClick={() => importInputRef.current?.click()}
          />
          <ToolButton
            icon="menu"
            ariaLabel="More options"
            data-plot-more
            aria-haspopup="menu"
            aria-expanded={moreMenu !== null}
            onClick={(e) => {
              const r = e.currentTarget.getBoundingClientRect();
              setMoreMenu({ x: r.left, y: r.bottom + 2, doc: e.currentTarget.ownerDocument });
            }}
          />
          </span>
        </div>

        <div className="plot-spectrum__graph-wrap">
          <div className="plot-spectrum__db-axis" ref={setDbAxisEl} aria-hidden>
            {dbTicks.map((d) => (
              <span key={d} style={{ top: dbToY(d) }}>{correlation ? formatLevelTick(d) : <>{d}<small>dB</small></>}<i data-tick /></span>
            ))}
          </div>
          <div
            className="plot-spectrum__graph"
            ref={setGraphEl}
            data-plot-spectrum-graph
            data-pannable={pannable ? '' : undefined}
            role="slider"
            tabIndex={0}
            aria-label="Spectrum cursor"
            aria-orientation="horizontal"
            aria-valuemin={Math.round(fMin)}
            aria-valuemax={Math.round(fMax)}
            aria-valuenow={Math.round(xToHz(hover ? hover.x : graphW / 2))}
            aria-valuetext={graphValueText}
            onKeyDown={onGraphKeyDown}
            onBlur={() => { keyXRef.current = null; setHover((h) => (h?.key ? null : h)); }}
            onMouseMove={(e) => {
              // the pointer takes the cursor over; the next key starts afresh
              keyXRef.current = null;
              const r = e.currentTarget.getBoundingClientRect();
              setHover({
                x: Math.max(0, Math.min(graphW, ((e.clientX - r.left) / r.width) * graphW)),
                y: Math.max(0, Math.min(graphH, ((e.clientY - r.top) / r.height) * graphH)),
              });
            }}
            onMouseLeave={() => setHover(null)}
          >
            <svg viewBox={`0 0 ${graphW} ${graphH}`} preserveAspectRatio="none" data-curve-style={settings.curveStyle} role="img" aria-label={shown.length ? `Spectrum of ${shown.map((p) => p.name).join(', ')}` : 'No spectrum plotted'}>
              {grid && dbTicks.map((d) => <line key={`h${d}`} className="plot-spectrum__grid" x1={0} x2={graphW} y1={dbToY(d)} y2={dbToY(d)} />)}
              {grid && hzGrid.map((h) => <line key={`v${h}`} className="plot-spectrum__grid" x1={hzToX(h)} x2={hzToX(h)} y1={0} y2={graphH} />)}
              {(() => {
                // EVERY CURVE IS FILLED (2026-11-16, "I really like the
                // transparent body under the curve... can we keep it when we
                // have multiple curves?"): all the fills first, every line on
                // top, so no fill hides a line; fainter when several overlap.
                // OUTLINED keeps that faint body; FILLED makes it solid
                // (2026-12-14) — the svg's data-curve-style, PlotSpectrumWindow.css
                // The SELECTED curve is drawn last and, among several, thicker
                const lines = drawOrder.map((p) => ({ p, d: pathFor(spectra.get(p.id)!) }));
                return (
                  <>
                    {lines.map(({ p, d }) => (
                      <path
                        key={`fill-${p.id}`}
                        d={`${d}L${graphW},${graphH}L0,${graphH}Z`}
                        fill={p.colour}
                        className="plot-spectrum__fill"
                        data-plot-fill={p.id}
                        data-several={shown.length > 1 ? '' : undefined}
                      />
                    ))}
                    {lines.map(({ p, d }) => (
                      <path
                        key={p.id}
                        d={d}
                        stroke={p.colour}
                        className="plot-spectrum__curve"
                        data-plot-curve={p.id}
                        data-focused={selectedId === p.id ? '' : undefined}
                        data-several={shown.length > 1 ? '' : undefined}
                      />
                    ))}
                  </>
                );
              })()}
              {/* NO CROSSHAIR FOR THE MOUSE (2026-12-08, "perhaps we don't need
                  the cross hair lines" — beside the peak line they were noise):
                  the pointer marks the cursor. The KEYBOARD cursor has no
                  pointer, so it keeps one faint vertical line */}
              {hover?.key && plots.length > 0 && (
                <line className="plot-spectrum__crosshair" x1={hover.x} x2={hover.x} y1={0} y2={graphH} />
              )}
            </svg>
            {/* zoomed in, a scrollbar for each axis that is lies over the graph's edge */}
            {zoomed && (
              <SpectrumScrollbar axis="frequency" label="Frequency" start={span.start} share={span.share} onScroll={scrollFrequency} lengthPx={graphW - 18} />
            )}
            {levelsZoomed && (
              <SpectrumScrollbar
                axis="level"
                label="Level"
                {...dbViewSpan(dbView, ownTop)}
                onScroll={(to) => setDbView((v) => scrollDbView(v, ownTopRef.current, to))}
                lengthPx={graphH - 18}
              />
            )}
            {plots.length === 0 && (
              <p className="plot-spectrum__empty">Make a selection, then press Plot spectrum</p>
            )}
            {/* NO LEGEND (the v2 design): the table's swatches are the key */}
            {cursorReading && peakNear && readoutPlot && (() => {
              const yPct = (db: number) => (Math.max(0, Math.min(graphH, dbToY(db))) / graphH) * 100;
              // the DOT marks the nearest peak of the drawn line
              return (
                <>
                  {/* THE PEAK LINE (2026-12-08, the spec's AC12 — Audacity 3's red
                      line — "dot + line"): a thin line down the graph through the
                      dot, so the peak reads against the frequency axis; its own
                      colour (the CSS), the dot says which curve it is on */}
                  <span className="plot-spectrum__peak-line" data-plot-peak-line style={{ left: `${(peakNear.x / graphW) * 100}%` }} />
                  <span className="plot-spectrum__line-dot" data-plot-line-dot style={{ left: `${(peakNear.x / graphW) * 100}%`, top: `${yPct(peakNear.db)}%`, background: readoutPlot.colour }} />
                  {/* THE READOUT IS ON THE GRAPH AGAIN (2026-12-28, "putting the
                      current cursor and peak position back onto the graph as it's
                      eating up space" — the strip under the graph, the v2
                      design's since 2026-12-09, cost ~48px of graph): a small
                      panel PINNED in the top-right corner, where spectra are
                      usually lowest, shown only while there is a reading (the
                      pointer or the keyboard cursor on the graph); it does not
                      dodge the pointer ("Don't dodge the pointer"). CURSOR, the
                      pointer's place and the level at its height; PEAK, the
                      summit the dot is on */}
                  <div className="plot-spectrum__readout" data-plot-readout>
                    <span
                      className="plot-spectrum__reading"
                      data-plot-cursor-reading
                      data-hz={correlation ? 1 / cursorReading.hz : cursorReading.hz}
                      data-lag={correlation ? cursorReading.hz : undefined}
                      data-db={cursorReading.db}
                    ><b>Cursor:</b> {placeText(cursorReading.hz)} = {levelText(cursorReading.db)}</span>
                    <span
                      className="plot-spectrum__reading"
                      data-plot-peak-reading
                      data-hz={correlation ? 1 / peakNear.hz : peakNear.hz}
                      data-lag={correlation ? peakNear.hz : undefined}
                      data-db={peakNear.db}
                    ><b>Peak:</b> {placeText(peakNear.hz)} = {levelText(peakNear.db)}</span>
                  </div>
                </>
              );
            })()}
          </div>
          <div className="plot-spectrum__hz-axis" aria-hidden>
            {hzTicks.map((h) => (
              <span key={h} style={{ left: `${(hzToX(h) / graphW) * 100}%` }}>{correlation ? <>{+h.toPrecision(6)}<small>s</small></> : <>{formatHzTick(h)}<small>Hz</small></>}<i data-tick /></span>
            ))}
          </div>
        </div>

        {/* THE DESIGN SYSTEM'S TABLE, the plugin manager's (2026-12-08,
            "There's a table in the manage plugins, can we reuse those table
            components?") — its header, rows, cells and lines; the roles,
            focus and data hooks passed through */}
        <Table
          className="plot-spectrum__table"
          role="table"
          aria-label="Plotted curves"
          aria-multiselectable
          data-plot-table
          {...tableTip.handlers}
          maxBodyHeight={PLOT_TABLE_MAX_BODY}
          style={{ '--list-item-bg-active': theme.background.table.row.selected } as React.CSSProperties}
        >
          <TableHeader role="rowgroup" rowProps={{ role: 'row' }}>
            {tableColumns.map((c) => (
              <TableHeaderCell key={c.label ?? c.name} role="columnheader" aria-label={c.label} width={c.width} flexGrow={!c.width}>{c.name}</TableHeaderCell>
            ))}
          </TableHeader>
          <TableBody role="rowgroup">
            {plots.length === 0 && (
              <TableRow role="row" className="plot-spectrum__row--empty">
                <TableCell role="cell" flexGrow secondary>Plotted curves appear here</TableCell>
              </TableRow>
            )}
            {plots.map((p) => (
              <TableRow
                key={p.id}
                role="row"
                tabIndex={0}
                aria-selected={pickedRows.has(p.id)}
                selected={pickedRows.has(p.id)}
                className="plot-spectrum__row"
                data-plot-row={p.id}
                data-focused={selectedId === p.id ? '' : undefined}
                data-hidden={(comparing && p.hidden) || offGraph(p) ? '' : undefined}
                data-other-algorithm={offGraph(p) ? '' : undefined}
                // A CLICK SELECTS: the curve comes to the front and the readout
                // reads it; the project is not touched. It stays selected.
                data-picked={pickedRows.has(p.id) ? '' : undefined}
                onClick={(e) => {
                  if (e.shiftKey) pickRange(p);
                  else if (e.metaKey || e.ctrlKey) togglePicked(p);
                  else focusPlot(p);
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    if (e.metaKey || e.ctrlKey) togglePicked(p);
                    else if (e.shiftKey) pickRange(p);
                    else focusPlot(p);
                  }
                  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'a') {
                    e.preventDefault(); e.stopPropagation();
                    setPicked(new Set(plots.map((q) => q.id)));
                  }
                  if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); removePlots(actionRows(p.id).map((q) => q.id)); }
                }}
              >
                <TableCell role="cell" width={PLOT_TABLE_COLUMNS[0].width} className="plot-spectrum__eye-cell">
                  <button
                    type="button"
                    className="plot-spectrum__eye musescore-icon"
                    data-plot-eye={p.id}
                    aria-label={`${p.hidden ? 'Show' : 'Hide'} ${p.name}`}
                    aria-disabled={comparing ? undefined : true}
                    data-tooltip={comparing ? (p.hidden ? 'Show curve' : 'Hide curve') : COMPARE_ONLY_NOTE}
                    onClick={(e) => { e.stopPropagation(); if (comparing) togglePlotHidden(p.id); }}
                  >{p.hidden ? '\uEF54' : '\uEF53'}</button>
                </TableCell>
                <TableCell role="cell" width={PLOT_TABLE_COLUMNS[1].width} className="plot-spectrum__eye-cell">
                  {/* THE LOCK (2026-12-28, AC28): an OPEN padlock, faint and only
                      while the row is hovered or focused, while the curve
                      follows the settings; a CLOSED one, solid, once locked
                      (the font's LOCK_OPEN / LOCK_CLOSED); an imported curve
                      is always locked */}
                  <button
                    type="button"
                    className="plot-spectrum__lock musescore-icon"
                    data-plot-lock={p.id}
                    data-locked={p.locked || p.imported ? '' : undefined}
                    aria-pressed={!!(p.locked || p.imported)}
                    aria-disabled={p.imported || !comparing ? true : undefined}
                    data-resting={comparing ? undefined : ''}
                    data-tooltip={!comparing ? COMPARE_ONLY_NOTE : p.imported ? "Settings fixed by the file" : p.locked ? 'Unlock settings' : 'Lock settings'}
                    aria-label={p.imported ? `Settings fixed: ${p.name} keeps the file's values` : `Lock settings for ${p.name}`}
                    onClick={(e) => { e.stopPropagation(); if (!p.imported && comparing) togglePlotLocked(p.id); }}
                  >{p.locked || p.imported ? '\uEF5C' : '\uEF5D'}</button>
                </TableCell>
                <TableCell role="cell" flexGrow className="plot-spectrum__curve-cell">
                  {/* a line in the curve's colour on the graph's dark, the v2 design's swatch */}
                  <span className="plot-spectrum__swatch"><i style={{ background: p.colour }} /></span>
                  {/* a plotted curve is its number under the Curve heading; an imported one, its file's name */}
                  {/* "3 · Drums": the curve's number and its track (2026-12-09 — the
                      v2 frame shows the number alone; with a curve per track the
                      name says which is which) */}
                  {(() => {
                    const settingsText = p.locked ? lockedLabel(p) : null;
                    const label = p.imported ? p.name : <>{p.id}<span className="plot-spectrum__curve-track"> · {tracksLabel(p.source!.tracks)}</span>{settingsText && <span className="plot-spectrum__curve-settings" data-plot-settings>{'\u00A0· '}{settingsText}</span>}</>;
                    if (tier !== 'narrow') return label;
                    // NARROW: the times a second line under the curve
                    const start = p.source?.startTime ?? p.imported?.startTime;
                    const end = p.source?.endTime ?? p.imported?.endTime;
                    return (
                      <span className="plot-spectrum__curve-text">
                        <span className="plot-spectrum__curve-name">{label}</span>
                        {start !== undefined && end !== undefined && (
                          <small className="plot-spectrum__curve-times">{formatPlotTime(start)} – {formatPlotTime(end)} · {formatPlotDuration(end - start)}</small>
                        )}
                      </span>
                    );
                  })()}
                  {/* an imported curve made with another algorithm cannot be re-plotted under this one */}
                  {p.imported && offGraph(p) && (
                    <small className="plot-spectrum__algorithm-note">{SPECTRUM_ALGORITHMS.find((a) => a.id === p.imported!.algorithm)?.label} only</small>
                  )}
                </TableCell>
                {(() => {
                  // an imported curve shows what its file said, a dash for what it did not
                  const start = p.source?.startTime ?? p.imported?.startTime;
                  const end = p.source?.endTime ?? p.imported?.endTime;
                  return (
                    <>
                      {showTimes && <TableCell role="cell" width={columnWidth('Start time')}>{start !== undefined ? formatPlotTime(start) : '—'}</TableCell>}
                      {showTimes && <TableCell role="cell" width={columnWidth('Finish time')}>{end !== undefined ? formatPlotTime(end) : '—'}</TableCell>}
                      {showDuration && <TableCell role="cell" width={columnWidth('Duration')}>{start !== undefined && end !== undefined ? formatPlotDuration(end - start) : '—'}</TableCell>}
                    </>
                  );
                })()}
                <TableCell role="cell" width={columnWidth('Actions')} className="plot-spectrum__actions">
                  {/* FILLED BUTTONS, the toolbar's ToolButton (2026-12-08,
                      "make the delete and options button actual buttons
                      with bgs") */}
                  <ToolButton
                    icon="menu"
                    data-plot-menu={p.id}
                    ariaLabel={`${p.name} options`}
                    aria-haspopup="menu"
                    aria-expanded={colourMenu?.id === p.id}
                    onClick={(e) => {
                      e.stopPropagation();
                      const r = e.currentTarget.getBoundingClientRect();
                      setColourMenu({ id: p.id, x: r.left, y: r.bottom + 2, doc: e.currentTarget.ownerDocument });
                    }}
                  />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
        {tableTip.node}

        {/* THE ROW'S ⋯ MENU: the plot's colour (2026-11-17, "perhaps we
            also need an option to change the plot color. A menu button on
            each table item") — the clip palette by name, the current one
            checked; portalled to the row's own document so the OS
            window's menu stays in its window */}
        {colourMenu && (() => {
          const plot = plots.find((p) => p.id === colourMenu.id);
          if (!plot) return null;
          const close = () => setColourMenu(null);
          return (
            <ContextMenu isOpen onClose={close} x={colourMenu.x} y={colourMenu.y} portalTo={colourMenu.doc.body} className="plot-spectrum__colour-menu">
              {/* THE ROW'S ⋯ IN TWO GROUPS (2026-12-28, "rejig the row items'
                  context menu so that the crud operations are together"): the
                  curve itself — Duplicate · Remove — then what is done with
                  it — Export · Plot color ▸. Export and Remove came into the
                  menu on 2026-12-09 ("let's tuck the export and delete into
                  the 3dot menu") */}
              {(() => {
                const rows = actionRows(plot.id);
                const n = rows.length > 1 ? ` ${rows.length} curves` : '';
                return (
                  <>
                    <ContextMenuItem label="Duplicate" icon={<Icon name="copy" size={16} />} onClick={() => duplicatePlot(plot.id)} onClose={close} />
                    <ContextMenuItem label={`Remove${n}`} icon={<Icon name="trash" size={16} />} onClick={() => removePlots(rows.map((q) => q.id))} onClose={close} />
                    <div className="context-menu-separator" role="separator" />
                    <ContextMenuItem label={`Export${n}`} icon={<Icon name="export" size={16} />} onClick={() => exportPlots(rows)} onClose={close} />
                  </>
                );
              })()}
              {/* PLOT COLOR ▸ (2026-12-28, "Let's get curve colour as a child
                  item of 'Plot color'" — the app's Track color ▸ / Clip
                  color ▸; the colours were the menu's own items until then).
                  A submenu's items close the menu themselves */}
              <ContextMenuItem label="Plot color" onClose={close}>
                {PLOT_COLOUR_CHOICES.map((c) => (
                  <ContextMenuItem
                    key={c}
                    label={c[0].toUpperCase() + c.slice(1)}
                    checked={plot.colour === clipHex[c]}
                    icon={<i className="plot-spectrum__menu-swatch" style={{ background: clipHex[c] }} />}
                    onClick={() => { setPlotColour(plot.id, clipHex[c]); close(); }}
                    onClose={close}
                  />
                ))}
              </ContextMenuItem>
            </ContextMenu>
          );
        })()}

        {/* THE TOOL ROW'S ⋯ (the v2 design draws it, not its items — my
            call, 2026-12-09): what acts on the graph or every curve at once */}
        {moreMenu && (() => {
          const close = () => setMoreMenu(null);
          return (
            <ContextMenu isOpen onClose={close} x={moreMenu.x} y={moreMenu.y} portalTo={moreMenu.doc.body} className="plot-spectrum__more-menu">
              <ContextMenuItem
                label="Mix selected tracks into one curve"
                checked={settings.mixTracks}
                onClick={() => setSettings({ mixTracks: !settings.mixTracks })}
                onClose={close}
              />
              <div className="context-menu-separator" role="separator" />
              {/* SHOW GRID LIVES HERE (2026-12-28, "Perhaps show grid can go into
                  3 dot menu?" — the summary button's long names wrapped the
                  tool row), with the graph's other looks */}
              <ContextMenuItem
                label="Show grid"
                checked={grid}
                onClick={() => setGrid(!grid)}
                onClose={close}
              />
              {/* LINEAR FREQUENCY SCALE LIVES HERE TOO (2026-12-28, "Should
                  linear/log go into 3 dot menu too?"): the axis's own labels
                  show which it is; a correlation's lag axis is always linear,
                  so it is dimmed there */}
              <ContextMenuItem
                label="Linear frequency scale"
                checked={linear}
                disabled={correlation}
                onClick={() => setLinear(!linear)}
                onClose={close}
              />
              <div className="context-menu-separator" role="separator" />
              <ContextMenuItem
                label="Outlined curves"
                checked={settings.curveStyle === 'outlined'}
                onClick={() => setSettings({ curveStyle: 'outlined' })}
                onClose={close}
              />
              <ContextMenuItem
                label="Filled curves"
                checked={settings.curveStyle === 'filled'}
                onClick={() => setSettings({ curveStyle: 'filled' })}
                onClose={close}
              />
              <div className="context-menu-separator" role="separator" />
              <ContextMenuItem label="Reset zoom" disabled={!pannable} onClick={resetZoom} onClose={close} />
              <ContextMenuItem
                label="Show all curves"
                disabled={!plots.some((p) => p.hidden)}
                onClick={() => setPlots((ps) => ps.map((p) => (p.hidden ? { ...p, hidden: false } : p)))}
                onClose={close}
              />
              <ContextMenuItem
                label="Remove all curves"
                disabled={plots.length === 0}
                onClick={() => { setPlots([]); setFocusedId(null); }}
                onClose={close}
              />
            </ContextMenu>
          );
        })()}

      </div>
  );

  if (!isOpen) return null;

  // AN OS WINDOW (2026-11-16, "that window has got to be able to float
  // outside the application window. We did it with the floating panels"):
  // the panels' PopoutPanel, so it can sit on another display beside the
  // project. The in-app non-modal window is the fallback for a browser
  // that blocks the popup.
  if (osWindow && !popupBlocked) {
    return (
      <PopoutPanel title="Plot spectrum" width={OPEN_WIDTH} height={openHeight()} frame="dialog" os={os} onClose={onClose} onBlocked={() => setPopupBlocked(true)}>
        {presetBar}
        {selectionBar}
        <div className="dialog__body plot-spectrum-body">{body}</div>
        {footer}
      </PopoutPanel>
    );
  }

  return (
    <Dialog
      isOpen={isOpen}
      title="Plot spectrum"
      onClose={onClose}
      os={os}
      nonModal
      loopTab
      closeOnClickOutside={false}
      className="plot-spectrum-window"
      width={OPEN_WIDTH}
      minHeight={0}
      minResizeWidth={MIN_WIDTH}
      // AC9: never smaller than it opened, as the OS window (main.cjs)
      minSizeIsOpeningSize
      headerContent={<div className="plot-spectrum__header-stack">{presetBar}{selectionBar}</div>}
      footer={footer}
    >
      {body}
    </Dialog>
  );
}
