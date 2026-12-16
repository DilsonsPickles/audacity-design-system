import type { MoveMembership } from '../utils/trackFolders';
import type { CutMode } from '../utils/cutOperations';
import type { Label as CoreLabel } from '@audacity-ui/core';
import type { SpectrogramScale, FadeShape } from '@audacity-ui/components';
import { ACTION_DOMAIN } from './reducers/domains';
import { normalizeTracksZOrder } from '../utils/clipZOrder';
import { resolveFocusedTrack } from '../utils/trackFocus';
import { selectionReducer } from './reducers/selectionReducer';
import { viewReducer } from './reducers/viewReducer';
import { recordingReducer } from './reducers/recordingReducer';
import { effectsReducer } from './reducers/effectsReducer';
import { midiReducer } from './reducers/midiReducer';
import { tracksDomainReducer } from './reducers/tracksDomainReducer';
import { clipsReducer } from './reducers/clipsReducer';
import { envelopeReducer } from './reducers/envelopeReducer';
import { masterTrackReducer } from './reducers/masterTrackReducer';
import { automationReducer } from './reducers/automationReducer';
import { MASTER_LANES, MASTER_LANE_TRACK_ID } from '../utils/automationLanes';
import type { AutomationLane, AutomationParam, AutomationPoint, LaneColour, LaneOwner, TrackAutomation } from '../utils/automationLanes';
import { MASTER_TRACK_DEFAULT_HEIGHT, type MasterTrackData } from '../utils/masterTrack';
import { TRACK_COLOR_PALETTE, expandSelectionToGroups, dissolveDegenerateGroups } from './reducers/shared';

// Re-exported for consumers that historically imported these from TracksContext.
export { TRACK_COLOR_PALETTE, expandSelectionToGroups, dissolveDegenerateGroups };

// TODO: Import proper Track and Clip types from @audacity-ui/core once they're defined
interface EnvelopePoint {
  time: number;
  db: number;
}

// Local Label interface for TracksContext (extends core Label with numeric id)
export interface Label extends Omit<CoreLabel, 'id'> {
  id: number;
}

interface DeletedRegion {
  startTime: number; // Relative to clip start (after trimStart)
  duration: number;   // Duration of the deleted region
}

export interface Clip {
  id: number;
  name: string;
  start: number;
  duration: number;
  waveform?: number[];
  waveformLeft?: number[];
  waveformRight?: number[];
  waveformRms?: number[];
  waveformLeftRms?: number[];
  waveformRightRms?: number[];
  envelopePoints: EnvelopePoint[];
  selected?: boolean;
  trimStart?: number;
  fullDuration?: number;
  /** Visual time-stretch factor (canvas / source). Long stored at
   *  runtime by STRETCH_CLIP but missing from this type (the backlog's
   *  "stretchFactor onto the sandbox Clip type" item, closed 2026-11-12
   *  with the paste-merge work, which reads it too). */
  stretchFactor?: number;
  deletedRegions?: DeletedRegion[]; // Sorted, non-overlapping deleted regions
  color?: 'cyan' | 'blue' | 'violet' | 'magenta' | 'red' | 'orange' | 'yellow' | 'green' | 'teal';
  /** The clip's OWN colour, set by the user (Clip properties panel /
   *  clip menu, 2026-10-02). Absent = the track's. `color` above is the
   *  track-colour MIRROR that MOVE_CLIP / paste / seeding keep in step
   *  with the destination track — never read for rendering, never the
   *  user's choice; this is. */
  ownColor?: 'cyan' | 'blue' | 'violet' | 'magenta' | 'red' | 'orange' | 'yellow' | 'green' | 'teal';
  /** Pitch shift in semitones (the Clip properties panel, 2026-10-02);
   *  absent = none. Audible: the audio engine plays a pitched or
   *  stretched clip through a GrainPlayer. */
  pitchSemitones?: number;
  /** The clip plays and draws BACKWARDS (the Clip properties panel's
   *  Reverse, 2026-10-07). The source is left as it is: `trimStart` is
   *  then measured on the MIRRORED source (REVERSE_CLIP remaps it), so
   *  the waveform, the audio and the trims all agree. */
  reversed?: boolean;
  groupId?: string;
  /** Clip fade lengths in seconds (equal-power; same curves as the
   *  overlap crossfade). Absent/0 = no fade. Baked into playback and
   *  mixdown by @audacity-ui/audio's crossfadeGain. */
  fadeIn?: number;
  fadeOut?: number;
  /** Curve shape exponents (default 1 = equal-power) — the crossfade
   *  intersection node's state; extents never move, curves bend. */
  /** Fade curve: exponent on the equal-power base (1 = equal-power,
   *  2 = S-curve), 'linear', or the handle a quick fade's S-curve is
   *  bent through. Absent = the default for the kind of
   *  fade the edge is wearing — S-curve for a quick fade, equal-power
   *  for a crossfade (DEFAULT_*_SHAPE in components' clipCrossfades). */
  fadeInShape?: FadeShape;
  fadeOutShape?: FadeShape;
  /** The crossfade's own curve shapes on this clip's edges — the
   *  intersection node's state (2026-10-01); the quick fades' shapes
   *  above are never read by a crossfade and survive one untouched */
  crossfadeInShape?: number | 'linear';
  crossfadeOutShape?: number | 'linear';
  /**
   * Original clip id that owns the audio buffer. When a clip is split,
   * the right segment gets a new id but should still play from the
   * same source buffer — `sourceClipId` carries that mapping forward
   * so the audio engine can look the buffer up by source.
   */
  sourceClipId?: number;
}

export interface Effect {
  id: string;
  name: string;
  enabled: boolean;
  parameters?: Record<string, unknown>; // open effect-param shape
  /** Unique on its track, given when the effect is added or loaded: what
   *  the automation of its parameters is keyed by (`id` is not unique) */
  instanceId?: number;
}

export interface Track {
  id: number;
  name: string;
  type?: 'audio' | 'label' | 'midi' | 'folder'; // Track type: audio (default), label, midi, or folder (organisational container row)
  color?: typeof TRACK_COLOR_PALETTE[number]; // Assigned at creation, persists across reorder
  /** Track-ID of the folder this row belongs to. Folder rows may
   *  carry one too — groups nest, to any depth. A folder's whole
   *  subtree sits contiguously below its row (utils/trackFolders.ts). */
  folderId?: number;
  /** Folder rows only: children hidden (zero effective height). */
  collapsed?: boolean;
  height?: number;
  /** The track's sample rate in Hz, as the real build's per-track rate
   *  (its track context menu's "Rate:" submenu); absent = the project's,
   *  the audio engine's context rate. An empty track takes an imported
   *  file's rate, as Audacity 3's new track does (2026-10-20). */
  sampleRate?: number;
  /** The samples' format — the track menu's Format ▸ (2026-10-29);
   *  absent = 32-bit float. Stored only: the engine plays float. */
  sampleFormat?: 'int16' | 'int24' | 'float32';
  viewMode?: 'waveform' | 'spectrogram' | 'split';
  channelSplitRatio?: number; // For stereo tracks: ratio of top channel height (0-1, default 0.5)
  clips: Clip[];
  labels?: Label[];
  midiClips?: import('@audacity-ui/core').MidiClip[]; // MIDI clips for MIDI tracks
  effects?: Effect[]; // Track-specific effects chain
  effectsEnabled?: boolean; // Master toggle for all track effects (independent of individual effect states)
  waveformRulerFormat?: 'linear-amp' | 'logarithmic-db' | 'linear-db'; // Per-track waveform ruler format
  spectrogramScale?: SpectrogramScale; // Per-track spectrogram scale
  /** AUTOMATION LANES (2026-12-15): views under the track, as many as you
   *  like, each of one parameter's curve (utils/automationLanes.ts) */
  automationLanes?: AutomationLane[];
  /** THE LANES FOLDED AWAY (2026-12-15, "how can I collapse the lanes to
   *  save height?"): the header's chevron hides every lane of the track at
   *  once; they take no room in any column, and still play. The view —
   *  not on the undo chain, not an unsaved change; saved with the track. */
  automationLanesCollapsed?: boolean;
  /** The track's automation curves, one per parameter, absolute project seconds */
  automation?: TrackAutomation;
  spectrogramMinFreq?: number; // Per-track min frequency in Hz
  spectrogramMaxFreq?: number; // Per-track max frequency in Hz
  gain?: number; // Track gain in dB (-60 to +12, default -6)
  pan?: number; // Pan position (-100 to 100, default 0)
  muted?: boolean; // Whether the track is muted
  soloed?: boolean; // Whether the track is soloed
  instrument?: string; // MIDI instrument id (e.g. 'synth', 'fm-synth')
  /** User-picked header icon. When absent the icon is derived from
   *  `type` (mic for audio, midi for MIDI, etc). Kept as a loose
   *  string here so we don't need to import IconName across every
   *  reducer / test — TrackControlPanel narrows it at render time. */
  icon?: string;
}


export interface TimeSelection {
  startTime: number;
  endTime: number;
  renderOnCanvas?: boolean; // If false, only show in ruler (e.g., when clip is selected)
  /** Tracks the selection spans. Populated by the creating gesture
   *  (drag rows / focused track). Operations resolve scope via
   *  utils/timeSelectionScope.ts: this list → selectedTrackIndices →
   *  operation default. */
  tracks?: number[];
}

// SpectralSelection moved to SpectralSelectionContext for performance

export interface EnvelopeDragState {
  clip: Clip;
  pointIndex: number;
  trackIndex: number;
  clipX: number;
  clipWidth: number;
  clipY: number;
  clipHeight: number;
  startX: number;
  startY: number;
  deletedPoints: EnvelopePoint[];
  originalTime: number;
  isNewPoint?: boolean;
  hiddenPointIndices: number[];
  hasMoved?: boolean;
}

export interface EnvelopeSegmentDragState {
  clip: Clip;
  segmentStartIndex: number;
  segmentEndIndex: number;
  trackIndex: number;
  clipX: number;
  clipWidth: number;
  clipY: number;
  clipHeight: number;
  startY: number;
  startDb1: number;
  startDb2: number;
  isAltMode?: boolean;
  clickX?: number;
  clickY?: number;
  hasMoved?: boolean;
}

export interface ClipDragState {
  clip: Clip;
  trackIndex: number;
  offsetX: number;        // Offset from clip left edge to mouse
  initialX: number;       // Initial mouse X position
  initialTrackIndex: number;  // Track where drag started
  initialStartTime: number; // Initial start time of the clip being dragged
  selectedClipsInitialPositions?: Array<{
    clipId: number;
    trackIndex: number;
    startTime: number;
  }>;
  /** Option/Alt+drag (2026-09-30): the drag DUPLICATES. Nothing is
   *  copied at the press — an Option+click that never moves is still a
   *  click — so the first movement makes the copies (in place, over
   *  their sources) and rewrites this state to drag THEM; the sources
   *  stay where they are. Cleared once that has happened. */
  duplicateOnFirstMove?: boolean;
  /** The press was on a clip inside the TIME SELECTION: the press
   *  selected that clip alone (2026-09-30); the drag's first movement
   *  sweeps every clip the selection brackets into the drag —
   *  `selectedClipsInitialPositions` already lists them — selects them
   *  and drops the bracket. Cleared once that has happened. */
  sweepOnFirstMove?: boolean;
  /** A drag from an UNSELECTED clip (2026-12-01): the press selected
   *  nothing — released without moving it is a click, or with Shift the
   *  range select — so the first movement selects the dragged clip in
   *  place of what was selected. Cleared once that has happened. */
  selectOnFirstMove?: boolean;
  /** A drag from a SELECTED clip whose group is not all selected (a split's
   *  piece, 2026-12-01): `selectedClipsInitialPositions` already lists the
   *  whole group; the first movement selects it. Cleared once it has. */
  selectGroupOnFirstMove?: boolean;
  /** A drag from an unselected clip of the ENTERED group (2026-12-09): the
   *  first movement selects that clip alone and keeps the group entered,
   *  in place of `selectOnFirstMove`'s whole-group select */
  selectAloneInGroup?: string;
}

export interface StereoChannelResizeDragState {
  trackIndex: number; // Index of stereo track being resized
  clipId: number; // ID of the clip being resized
  startY: number; // Initial Y position when drag started
  startSplitRatio: number; // Initial channel split ratio
  clipY: number; // Y position of the clip top
  clipHeight: number; // Total height of the clip
}

// State interface
/** What of the master is on the undo chain: its volume line, its lanes
 *  and its effects' curves (2026-12-16; the envelope alone until then) */
export interface MasterDoc {
  envelope: EnvelopePoint[];
  automation: TrackAutomation;
  lanes: AutomationLane[];
}

export interface TracksState {
  tracks: Track[];
  /** Undo history: snapshots of the `tracks` array prior to a destructive
   *  action. Kept on `TracksState` so the reducer can manage it without
   *  pulling in a separate store. Capped at MAX_UNDO_HISTORY. */
  past: Track[][];
  /** Redo stack — snapshots that an UNDO has surfaced and a subsequent
   *  destructive action would clear. */
  future: Track[][];
  /** Name of the coalesce group the previous undoable action belonged
   *  to, e.g. 'clip-drag'. Lets the wrapper merge all the mousemoves of
   *  a single drag into one undo entry. Null between gestures. */
  lastUndoCoalesceGroup: string | null;
  /** Wall-clock timestamp of the previous undoable action. Used with
   *  COALESCE_TIMEOUT_MS to break two consecutive same-group gestures
   *  apart when the user clearly paused between them. */
  lastUndoTimestamp: number | null;
  /** AN UNDO GESTURE IN PROGRESS (2026-10-14, the Fades dialog's live
   *  preview): the `tracks` as they were at BEGIN_UNDO_GESTURE. While it
   *  is set, undoable actions apply without pushing to `past` — the
   *  dialog's every keystroke previews on the clip — END_UNDO_GESTURE
   *  pushes this one snapshot (one undo step for the whole dialog) and
   *  CANCEL_UNDO_GESTURE restores it and pushes nothing. Null between
   *  gestures. Unlike the coalesce groups, no timeout breaks it. */
  undoGesture: Track[] | null;
  /** THE MASTER VOLUME AUTOMATION'S UNDO STACKS (2026-12-15, the master
   *  row): they run one-for-one beside `past` / `future` / `undoGesture` —
   *  every entry pushed to one is pushed to the other — so an undo step
   *  restores the tracks and the master curve as they were together, and a
   *  clip edit never puts back an old master curve or the other way round. */
  pastMaster: MasterDoc[];
  futureMaster: MasterDoc[];
  undoGestureMaster: MasterDoc | null;
  /** UNSAVED CHANGES FOLLOW THE UNDO STACK (2026-12-09, projects are
   *  files): `revision` names the document as it is now — every edit gets a
   *  new one, and undo / redo bring back the revision of the document they
   *  restore (`pastRevisions` / `futureRevisions` run beside `past` /
   *  `future`). The project is unsaved while `revision` is not
   *  `savedRevision` (`hasUnsavedChanges`); MARK_SAVED sets it, MARK_UNSAVED
   *  sets one no revision has (a project brought back with edits it never
   *  saved). Selection, focus and track heights are not edits. */
  revision: number;
  /** The last revision handed out — never reused, whatever is undone */
  revisionCounter: number;
  pastRevisions: number[];
  futureRevisions: number[];
  savedRevision: number;
  selectedTrackIndices: number[];
  focusedTrackIndex: number | null;
  selectedLabelIds: string[]; // Array of selected label IDs (format: "trackIndex-labelId")
  envelopeMode: boolean;
  envelopeAltMode: boolean;
  spectrogramMode: boolean;
  splitMode: boolean; // S key: click-to-split tool
  timeSelection: TimeSelection | null;
  clipDurationIndicator: { startTime: number; endTime: number } | null; // Shows clip duration in ruler without affecting canvas
  playheadPosition: number; // in seconds
  hoveredPoint: { trackIndex: number; clipId: number; pointIndex: number } | null;
  // Stores track view modes before spectrogram overlay was applied
  viewModesBeforeOverlay: (('waveform' | 'spectrogram' | 'split') | undefined)[] | null;
  cutMode: CutMode; // 'split' or 'ripple'
  // Recording state. The mic's METER is not here: it is read 60 times a
  // second and lives in utils/recordingMeterStore.ts, so a reading re-renders
  // the one track header that shows it and nothing else (2026-12-09).
  isRecording: boolean;
  recordingTrackIndex: number | null;
  recordingStartTime: number; // Timestamp when recording started
  // Track last selected clip for shift-click range selection
  lastSelectedClip: { trackIndex: number; clipId: number } | null;
  /** THE GROUP THE USER HAS ENTERED (2026-12-09, "Like entering a group in
   *  adobe illustrator"): set by the second click on a clip of a selected
   *  group (SELECT_CLIPS `enterGroup`), cleared by every other clip
   *  selection. While the selection is wholly inside it
   *  (utils/groupMoves.ts `isInsideGroup`), a move takes the selected clips
   *  alone, not their group. Left behind by other actions it counts for
   *  nothing: the selection decides. */
  enteredGroupId: string | null;
  /** THE SELECTED AUTOMATION LANE (2026-12-16, "fighting the urge to click a
   *  lane to select it"): one lane at a time, by its track's ID (so it
   *  follows a reorder) and its own. Set by SELECT_AUTOMATION_LANE, which
   *  selects its track too; let go by any other selection. READ IT THROUGH
   *  `selectedLaneOf` (utils/automationLanes.ts): it counts only while the
   *  lane is there, shown, and its track is selected. Selection, not an
   *  edit: never on the undo chain. */
  selectedLane: { trackId: number; laneId: number } | null;
  // Master effects chain (applied to all tracks)
  masterEffects: Effect[];
  // Master toggle for all master effects (independent of individual effect states)
  masterEffectsEnabled: boolean;
  /** THE MASTER ROW (2026-12-15): the master volume automation, in
   *  ABSOLUTE PROJECT SECONDS, an edit on the undo chain; whether the row
   *  is shown and its height are the view — not undoable, not an unsaved
   *  change. Hidden automation still plays. */
  masterEnvelope: EnvelopePoint[];
  showMasterTrack: boolean;
  masterTrackHeight: number;
  /** THE MASTER'S AUTOMATION LANES (2026-12-16): the tracks' lanes, owned
   *  by the master — views (`masterLanes`) of its EFFECTS' parameters and
   *  their curves (`masterAutomation`, keyed `fx:<instance id>:<parameter
   *  id>` over `masterEffects`), under the master row. The master's volume
   *  stays its row's own line, `masterEnvelope`. Edited by the automation
   *  actions with the owner `'master'`; on the undo chain with the
   *  envelope (`MasterDoc`), heights and the fold being the view. */
  masterLanes: AutomationLane[];
  masterAutomation: TrackAutomation;
  masterLanesCollapsed: boolean;
  // Counter for cycling through TRACK_COLOR_PALETTE on each new track
  nextTrackColorIndex: number;
  // Piano roll state
  pianoRollOpen: boolean;
  pianoRollTrackIndex: number | null;
  pianoRollClipIndex: number | null;
  pianoRollSnap: import('@audacity-ui/core').SnapGrid;
  pianoRollTimeBasis: 'beats' | 'seconds';
  pianoRollPixelsPerSecond: number;
  pianoRollScrollX: number;
  // Canvas snap grid (independent from piano roll)
  canvasSnap: import('@audacity-ui/core').SnapGrid;
}

// Action types
export type TracksAction =
  | { type: 'RESET_STATE' }
  /** A whole project's state swapped in — the project tabs (2026-11-12):
   *  each open tab keeps its project's state, undo history included */
  | { type: 'REPLACE_STATE'; payload: TracksState }
  | { type: 'MARK_SAVED' }
  | { type: 'MARK_UNSAVED' }
  | { type: 'UNDO' }
  | { type: 'REDO' }
  | { type: 'BEGIN_UNDO_GESTURE' }
  | { type: 'END_UNDO_GESTURE' }
  | { type: 'CANCEL_UNDO_GESTURE' }
  | { type: 'SET_TRACKS'; payload: Track[] }
  | { type: 'REPLACE_TRACKS_EDIT'; payload: Track[] }
  | { type: 'ADD_TRACK'; payload: Track | (Track & { insertAt?: number }) }
  | { type: 'UPDATE_TRACK'; payload: { index: number; track: Partial<Track> } }
  /** Set `muted: true` on the target track, `muted: false` on every
   *  other track. Powers ctrl/cmd+click on the M button — an exclusive
   *  mute that clears any existing mute pool. */
  | { type: 'SET_TRACK_MUTED_EXCLUSIVE'; payload: number }
  /** Set `soloed: true` on the target track, `soloed: false` on every
   *  other track. Powers ctrl/cmd+click on the S button — an exclusive
   *  solo that clears any existing solo pool. */
  | { type: 'SET_TRACK_SOLOED_EXCLUSIVE'; payload: number }
  | { type: 'DELETE_TRACK'; payload: number }
  | { type: 'DELETE_TRACKS'; payload: number[] }
  | { type: 'SET_SELECTED_TRACKS'; payload: number[] }
  | { type: 'SET_FOCUSED_TRACK'; payload: number | null }
  | { type: 'SET_ENVELOPE_MODE'; payload: boolean }
  | { type: 'SET_SPLIT_MODE'; payload: boolean }
  | { type: 'SET_ENVELOPE_ALT_MODE'; payload: boolean }
  | { type: 'SET_SPECTROGRAM_MODE'; payload: boolean }
  | { type: 'SET_TIME_SELECTION'; payload: TimeSelection | null }
  | { type: 'SET_PLAYHEAD_POSITION'; payload: number }
  | { type: 'SET_HOVERED_POINT'; payload: { trackIndex: number; clipId: number; pointIndex: number } | null }
  | { type: 'UPDATE_TRACK_HEIGHT'; payload: { index: number; height: number } }
  | { type: 'UPDATE_CHANNEL_SPLIT_RATIO'; payload: { index: number; ratio: number } }
  | { type: 'UPDATE_TRACK_VIEW'; payload: { index: number; viewMode: 'waveform' | 'spectrogram' | 'split' } }
  | { type: 'SELECT_CLIP'; payload: { trackIndex: number; clipId: number } }
  /** `exact`: these clips alone, a grouped clip's group not pulled in — a split's selection (2026-12-01) */
  | { type: 'SELECT_CLIPS'; payload: Array<{ trackIndex: number; clipId: number }>; exact?: boolean; enterGroup?: string }
  | { type: 'SELECT_CLIP_RANGE'; payload: { trackIndex: number; clipId: number } }
  | { type: 'SELECT_TRACK'; payload: number }
  | { type: 'UPDATE_CLIP_ENVELOPE_POINTS'; payload: { trackIndex: number; clipId: number; envelopePoints: EnvelopePoint[] } }
  | { type: 'UPDATE_CLIP'; payload: { trackIndex: number; clipId: number; updates: Partial<Clip> } }
  /** Same mutation as UPDATE_CLIP but NON-UNDOABLE — the live recording
   *  stream (duration growth ~60x/sec + waveform chunks + the completion
   *  write) must not create undo entries: they were flooding the 50-entry
   *  history within a second of recording, evicting the ADD_CLIP entry
   *  (and everything older), so undo stepped back through recording
   *  frames instead of removing the recorded clip. With this, a recording
   *  is exactly ONE undo entry (the ADD_CLIP): undo removes the clip,
   *  redo restores it fully completed. */
  | { type: 'UPDATE_RECORDING_CLIP'; payload: { trackIndex: number; clipId: number; updates: Partial<Clip> } }
  | { type: 'MOVE_CLIP'; payload: { clipId: number; fromTrackIndex: number; toTrackIndex: number; newStartTime: number } }
  | { type: 'SET_CLIP_FADE'; payload: { trackIndex: number; clipId: number; side: 'in' | 'out'; seconds: number } }
  | { type: 'ROLL_CROSSFADE'; payload: { trackIndex: number; outgoingClipId: number; incomingClipId: number; seamTime: number } }
  | { type: 'SET_CROSSFADE_SHAPE'; payload: { trackIndex: number; outgoingClipId: number; incomingClipId: number; outShape: number | 'linear'; inShape: number | 'linear' } }
  | { type: 'SET_CLIP_FADE_SHAPE'; payload: { trackIndex: number; clipId: number; side: 'in' | 'out'; shape: FadeShape } }
  | {
      type: 'APPLY_CLIP_PLACEMENT';
      payload: {
        placements: Array<{ clipId: number; trackIndex: number; start: number; duration: number }>;
        mutations: Array<
          | { type: 'trim'; clipId: number; trackIndex: number; newStart: number; newDuration: number; newTrimStart: number }
          | { type: 'split'; clipId: number; trackIndex: number; leftEnd: number; rightStart: number }
          | { type: 'delete'; clipId: number; trackIndex: number }
        >;
      };
    }
  | { type: 'ADD_CLIP'; payload: { trackIndex: number; clip: Clip } }
  | { type: 'TOGGLE_CLIP_SELECTION'; payload: { trackIndex: number; clipId: number } }
  | { type: 'DESELECT_ALL_CLIPS' }
  | { type: 'DELETE_CLIP'; payload: { trackIndex: number; clipId: number } }
  /** Delete a clip and CLOSE THE GAP it leaves — the clip menu's "Cut and… / Delete and…" (2026-10-14):
   *  the clip's span ripple-cut on its own track ('track') or every track ('all'), the real build's
   *  per-track-ripple / all-tracks-ripple; 'leave-gap' is plain DELETE_CLIP */
  | { type: 'DELETE_CLIP_CLOSE_GAP'; payload: { trackIndex: number; clipId: number; scope: 'track' | 'all' } }
  | { type: 'TRIM_CLIP'; payload: { trackIndex: number; clipId: number; newTrimStart: number; newDuration: number; newStart?: number } }
  | { type: 'STRETCH_CLIP'; payload: { trackIndex: number; clipId: number; newDuration: number; newStretchFactor: number; newStart?: number } }
  | { type: 'REVERSE_CLIP'; payload: { trackIndex: number; clipId: number } }
  | { type: 'DELETE_TIME_RANGE'; payload: { startTime: number; endTime: number } }
  | { type: 'ADD_LABEL'; payload: { trackIndex: number; label: Label } }
  | { type: 'UPDATE_LABEL'; payload: { trackIndex: number; labelId: number; label: Partial<Label> }  }
  | { type: 'SET_SELECTED_LABELS'; payload: string[] }
  | { type: 'TOGGLE_LABEL_SELECTION'; payload: string }
  | { type: 'SET_CUT_MODE'; payload: CutMode }
  | { type: 'START_RECORDING'; payload: { trackIndex: number } }
  | { type: 'STOP_RECORDING' }
  // Track effects actions
  | { type: 'ADD_TRACK_EFFECT'; payload: { trackIndex: number; effect: Effect } }
  | { type: 'UPDATE_TRACK_EFFECT'; payload: { trackIndex: number; effectIndex: number; updates: Partial<Effect> } }
  | { type: 'REMOVE_TRACK_EFFECT'; payload: { trackIndex: number; effectIndex: number } }
  | { type: 'REORDER_TRACK_EFFECTS'; payload: { trackIndex: number; fromIndex: number; toIndex: number } }
  | { type: 'TOGGLE_ALL_TRACK_EFFECTS'; payload: { trackIndex: number; enabled: boolean } }
  // Master effects actions
  | { type: 'SET_MASTER_EFFECTS'; payload: Effect[] }
  | { type: 'SET_MASTER_ENVELOPE'; payload: EnvelopePoint[] }
  // Automation lanes (2026-12-15)
  | { type: 'ADD_AUTOMATION_LANE'; payload: { trackIndex: LaneOwner; /** absent = an empty lane */ param?: AutomationParam } }
  | { type: 'SET_AUTOMATION_POINTS'; payload: { trackIndex: LaneOwner; param: AutomationParam; points: AutomationPoint[] } }
  | { type: 'SET_AUTOMATION_LANE_PARAM'; payload: { trackIndex: LaneOwner; laneId: number; param: AutomationParam } }
  | { type: 'REMOVE_AUTOMATION_LANE'; payload: { trackIndex: LaneOwner; laneId: number } }
  | { type: 'SET_AUTOMATION_LANE_HIDDEN'; payload: { trackIndex: LaneOwner; laneId: number; hidden: boolean } }
  | { type: 'SET_AUTOMATION_LANE_HEIGHT'; payload: { trackIndex: LaneOwner; laneId: number; height: number } }
  | { type: 'SET_AUTOMATION_LANES_COLLAPSED'; payload: { trackIndex: LaneOwner; collapsed: boolean } }
  | { type: 'SELECT_AUTOMATION_LANE'; payload: { trackIndex: LaneOwner; laneId: number } }
  | { type: 'DESELECT_AUTOMATION_LANE' }
  | { type: 'MOVE_AUTOMATION_LANE'; payload: { trackIndex: LaneOwner; laneId: number; /** the lane it lands just before; null = the end of the track's stack */ beforeLaneId: number | null } }
  | { type: 'SET_AUTOMATION_LANE_COLOR'; payload: { trackIndex: LaneOwner; laneId: number; /** absent = the envelope's own colour */ color?: LaneColour } }
  | { type: 'SET_SHOW_MASTER_TRACK'; payload: boolean }
  | { type: 'SET_MASTER_TRACK_HEIGHT'; payload: number }
  /** The master panel folded down to its title bar, or opened (2026-12-16): the view */
  | { type: 'SET_MASTER_PANEL_FOLDED'; payload: boolean }
  | { type: 'LOAD_MASTER_TRACK'; payload: MasterTrackData }
  | { type: 'ADD_MASTER_EFFECT'; payload: Effect }
  | { type: 'UPDATE_MASTER_EFFECT'; payload: { effectIndex: number; updates: Partial<Effect> } }
  | { type: 'REMOVE_MASTER_EFFECT'; payload: number }
  | { type: 'REORDER_MASTER_EFFECTS'; payload: { fromIndex: number; toIndex: number } }
  | { type: 'TOGGLE_ALL_MASTER_EFFECTS'; payload: boolean }
  | { type: 'MOVE_TRACK'; payload: { fromIndex: number; toIndex: number; membership?: MoveMembership } }
  | { type: 'GROUP_SELECTED_TRACKS' }
  | { type: 'GROUP_TRACKS'; payload: { trackIndices: number[] } }
  | { type: 'UNGROUP_FOLDER'; payload: { trackIndex: number } }
  | { type: 'ADD_TRACK_TO_FOLDER'; payload: { trackIndex: number; folderId: number } }
  | { type: 'REMOVE_TRACK_FROM_FOLDER'; payload: { trackIndex: number } }
  | { type: 'DUPLICATE_FOLDER'; payload: { trackIndex: number } }
  | { type: 'TOGGLE_FOLDER_COLLAPSED'; payload: { trackIndex: number } }
  | { type: 'MOVE_SELECTED_CLIPS'; payload: { deltaSeconds: number } }
  | { type: 'MOVE_SELECTED_CLIPS_TO_TRACK'; payload: { direction: 1 | -1 } }
  | { type: 'MOVE_SELECTED_CLIPS_TO_NEW_TRACK'; payload: { newTrack: Track } }
  | { type: 'DELETE_PROVISIONAL_TRACK'; payload: { trackId: number } }
  | { type: 'UPDATE_TRACK_RULER_FORMAT'; payload: { index: number; format: 'linear-amp' | 'logarithmic-db' | 'linear-db' } }
  | { type: 'UPDATE_TRACK_SPECTROGRAM_SCALE'; payload: { index: number; scale: SpectrogramScale } }
  | { type: 'UPDATE_TRACK_SPECTROGRAM_FREQ'; payload: { index: number; minFreq?: number; maxFreq?: number } }
  // Piano roll / MIDI actions
  | { type: 'SET_PIANO_ROLL_OPEN'; payload: { open: boolean; trackIndex?: number; clipIndex?: number } }
  | { type: 'GROUP_SELECTED_CLIPS' }
  | { type: 'UNGROUP_CLIPS'; payload: { groupId: string } }
  | { type: 'SET_CANVAS_SNAP'; payload: import('@audacity-ui/core').SnapGrid }
  | { type: 'SET_PIANO_ROLL_SNAP'; payload: import('@audacity-ui/core').SnapGrid }
  | { type: 'SET_PIANO_ROLL_TIME_BASIS'; payload: 'beats' | 'seconds' }
  | { type: 'ADD_MIDI_NOTE'; payload: { trackIndex: number; clipIndex: number; note: import('@audacity-ui/core').MidiNote } }
  | { type: 'DELETE_MIDI_NOTES'; payload: { trackIndex: number; clipIndex: number; noteIds: number[] } }
  | { type: 'UPDATE_MIDI_NOTE'; payload: { trackIndex: number; clipIndex: number; noteId: number; updates: Partial<import('@audacity-ui/core').MidiNote> } }
  | { type: 'SELECT_MIDI_NOTE'; payload: { trackIndex: number; clipIndex: number; noteId: number; additive?: boolean } }
  | { type: 'SELECT_MIDI_NOTES'; payload: { trackIndex: number; clipIndex: number; noteIds: number[]; additive?: boolean } }
  | { type: 'DESELECT_ALL_MIDI_NOTES'; payload: { trackIndex: number; clipIndex: number } }
  | { type: 'RESIZE_MIDI_NOTE'; payload: { trackIndex: number; clipIndex: number; noteId: number; newDuration: number } }
  | { type: 'SET_PIANO_ROLL_PIXELS_PER_SECOND'; payload: number }
  | { type: 'SET_PIANO_ROLL_SCROLL_X'; payload: number }
  | { type: 'ADD_MIDI_CLIP'; payload: { trackIndex: number; clip: import('@audacity-ui/core').MidiClip } };

// Initial state
export const initialState: TracksState = {
  tracks: [],
  past: [],
  future: [],
  lastUndoCoalesceGroup: null,
  lastUndoTimestamp: null,
  undoGesture: null,
  pastMaster: [],
  futureMaster: [],
  undoGestureMaster: null,
  revision: 0,
  revisionCounter: 0,
  pastRevisions: [],
  futureRevisions: [],
  savedRevision: 0,
  selectedTrackIndices: [],
  focusedTrackIndex: null,
  selectedLabelIds: [],
  envelopeMode: false,
  envelopeAltMode: false,
  spectrogramMode: false,
  splitMode: false,
  timeSelection: null,
  clipDurationIndicator: null,
  playheadPosition: 0,
  hoveredPoint: null,
  viewModesBeforeOverlay: null,
  cutMode: 'split', // Default to split cut mode
  isRecording: false,
  recordingTrackIndex: null,
  recordingStartTime: 0,
  lastSelectedClip: null,
  enteredGroupId: null,
  selectedLane: null,
  masterEffects: [],
  masterEffectsEnabled: true,
  masterEnvelope: [],
  showMasterTrack: false,
  masterTrackHeight: MASTER_TRACK_DEFAULT_HEIGHT,
  masterLanes: [],
  masterAutomation: {},
  masterLanesCollapsed: false,
  nextTrackColorIndex: 0,
  pianoRollOpen: false,
  pianoRollTrackIndex: null,
  pianoRollClipIndex: null,
  pianoRollSnap: { subdivision: 4 },
  pianoRollTimeBasis: 'beats',
  pianoRollPixelsPerSecond: 200,
  pianoRollScrollX: 0,
  canvasSnap: { subdivision: 1 },
};

// --- Undo / Redo plumbing -----------------------------------------------
const MAX_UNDO_HISTORY = 50;
/** Action types that produce an undo entry. Anything that mutates the
 *  `tracks` array in a user-visible way. UI-only actions (selection,
 *  focus, mode toggles, playhead, time selection, etc.) are intentionally
 *  excluded so the undo stack only carries meaningful edits. */
const UNDOABLE_ACTIONS = new Set<TracksAction['type']>([
  // Bulk
  'REPLACE_TRACKS_EDIT',
  // Track lifecycle
  'ADD_TRACK',
  'UPDATE_TRACK',
  'DELETE_TRACK',
  'DELETE_TRACKS',
  'MOVE_TRACK',
  'GROUP_SELECTED_TRACKS',
  'GROUP_TRACKS',
  'UNGROUP_FOLDER',
  'ADD_TRACK_TO_FOLDER',
  'REMOVE_TRACK_FROM_FOLDER',
  'DUPLICATE_FOLDER',
  // UPDATE_TRACK_HEIGHT and UPDATE_CHANNEL_SPLIT_RATIO are NOT undoable
  // (2026-10-29, "I don't think changing track height should be on the
  // undo chain"): a track's height is the view, not the project's
  // content — see `keepTrackView`, which also holds it through UNDO/REDO.
  // Clip lifecycle / edits
  'ADD_CLIP',
  'DELETE_CLIP',
  'DELETE_CLIP_CLOSE_GAP',
  'UPDATE_CLIP',
  'APPLY_CLIP_PLACEMENT',
  'DELETE_TIME_RANGE',
  'MOVE_CLIP',
  'TRIM_CLIP',
  'STRETCH_CLIP',
  'REVERSE_CLIP',
  'SET_CLIP_FADE',
  'ROLL_CROSSFADE',
  'SET_CROSSFADE_SHAPE',
  'SET_CLIP_FADE_SHAPE',
  'MOVE_SELECTED_CLIPS',
  'MOVE_SELECTED_CLIPS_TO_TRACK',
  'MOVE_SELECTED_CLIPS_TO_NEW_TRACK',
  'DELETE_PROVISIONAL_TRACK',
  'GROUP_SELECTED_CLIPS',
  'UNGROUP_CLIPS',
  // Envelope
  'UPDATE_CLIP_ENVELOPE_POINTS',
  'SET_MASTER_ENVELOPE',
  // Automation lanes: their content (hiding and resizing are the view)
  'ADD_AUTOMATION_LANE',
  'SET_AUTOMATION_POINTS',
  'REMOVE_AUTOMATION_LANE',
  'SET_AUTOMATION_LANE_PARAM',
  'SET_AUTOMATION_LANE_COLOR',
  'MOVE_AUTOMATION_LANE',
  // Labels
  'ADD_LABEL',
  'UPDATE_LABEL',
  // Effects
  'ADD_TRACK_EFFECT',
  'REMOVE_TRACK_EFFECT',
  'UPDATE_TRACK_EFFECT',
  'REORDER_TRACK_EFFECTS',
  'TOGGLE_ALL_TRACK_EFFECTS',
  // MIDI
  'ADD_MIDI_CLIP',
  'ADD_MIDI_NOTE',
  'DELETE_MIDI_NOTES',
  'UPDATE_MIDI_NOTE',
  'RESIZE_MIDI_NOTE',
]);

/** Actions that belong to a continuous gesture (e.g. clip drag fires
 *  MOVE_CLIP × N then APPLY_CLIP_PLACEMENT on mouseup). All actions in
 *  the same group are merged into a single undo entry — the snapshot
 *  taken at the first action of the gesture — so Cmd+Z restores the
 *  state from before the drag, not the state from one mousemove ago. */
const UNDO_COALESCE_GROUP: Partial<Record<TracksAction['type'], string>> = {
  MOVE_CLIP: 'clip-drag',
  MOVE_SELECTED_CLIPS: 'clip-drag',
  MOVE_SELECTED_CLIPS_TO_TRACK: 'clip-drag',
  MOVE_SELECTED_CLIPS_TO_NEW_TRACK: 'clip-drag',
  DELETE_PROVISIONAL_TRACK: 'clip-drag',
  TRIM_CLIP: 'clip-drag',
  STRETCH_CLIP: 'clip-drag',
  SET_CLIP_FADE: 'clip-fade-drag',
  ROLL_CROSSFADE: 'crossfade-roll',
  SET_CROSSFADE_SHAPE: 'crossfade-shape',
  SET_CLIP_FADE_SHAPE: 'clip-fade-drag',
  SET_MASTER_ENVELOPE: 'master-envelope-drag',
  SET_AUTOMATION_POINTS: 'automation-drag',
  UPDATE_CLIP_ENVELOPE_POINTS: 'envelope-drag',
  RESIZE_MIDI_NOTE: 'midi-resize',
  UPDATE_MIDI_NOTE: 'midi-resize',
  // APPLY_CLIP_PLACEMENT is intentionally absent: it's used both as the
  // settle action of a clip-drag AND as the standalone action the split
  // tool dispatches. The wrapper special-cases it so the drag settle
  // coalesces but a standalone split keeps its own undo entry.
};

/** Two same-group actions farther apart than this are treated as
 *  separate gestures and each get their own undo entry. Drag mousemoves
 *  fire every ~16ms, so this comfortably keeps a drag coalesced but
 *  any reaction-time pause breaks the group. */
const COALESCE_TIMEOUT_MS = 250;

/** A restored snapshot with the CURRENT view kept: each track still in
 *  the project keeps the height and channel split it has now, so undo
 *  and redo change the content and never resize a track (2026-10-29 —
 *  heights are off the undo chain, and a snapshot taken before a resize
 *  would otherwise put the old height back). Identity-preserving. */
function keepTrackView(restored: Track[], current: Track[]): Track[] {
  const view = new Map(current.map((t) => [t.id, t]));
  let changed = false;
  const out = restored.map((t) => {
    const now = view.get(t.id);
    if (!now) return t;
    const lanes = keepLaneView(t.automationLanes, now.automationLanes);
    // The lanes' fold is the view too — kept only while there are lanes to fold
    const folded = !!now.automationLanesCollapsed && !!lanes && lanes.length > 0;
    if (now.height === t.height && now.channelSplitRatio === t.channelSplitRatio && lanes === t.automationLanes
      && folded === !!t.automationLanesCollapsed) return t;
    changed = true;
    const { automationLanesCollapsed: _fold, ...rest } = t;
    return {
      ...rest, height: now.height, channelSplitRatio: now.channelSplitRatio,
      ...(lanes ? { automationLanes: lanes } : {}),
      ...(folded ? { automationLanesCollapsed: true } : {}),
    };
  });
  return changed ? out : restored;
}

/** A restored track's lanes keep the CURRENT lanes' view — hidden and
 *  height are not on the undo chain (automation lanes, 2026-12-15) */
function keepLaneView(restored: AutomationLane[] | undefined, current: AutomationLane[] | undefined): AutomationLane[] | undefined {
  if (!restored || !current) return restored;
  let changed = false;
  const out = restored.map((l) => {
    const now = current.find((c) => c.id === l.id);
    if (!now || (now.hidden === l.hidden && now.height === l.height)) return l;
    changed = true;
    return { ...l, hidden: now.hidden, height: now.height };
  });
  return changed ? out : restored;
}

const masterDocOf = (s: TracksState): MasterDoc => ({ envelope: s.masterEnvelope, automation: s.masterAutomation, lanes: s.masterLanes });
const masterDocChanged = (a: TracksState, b: TracksState): boolean =>
  a.masterEnvelope !== b.masterEnvelope || a.masterAutomation !== b.masterAutomation || a.masterLanes !== b.masterLanes;
const sameMasterDoc = (doc: MasterDoc, s: TracksState): boolean =>
  doc.envelope === s.masterEnvelope && doc.automation === s.masterAutomation && doc.lanes === s.masterLanes;
/** The master put back to a snapshot; its lanes keep their CURRENT view
 *  (heights), and the fold stays only while there are lanes to fold */
function withMasterDoc(state: TracksState, doc: MasterDoc | undefined): Pick<TracksState, 'masterEnvelope' | 'masterAutomation' | 'masterLanes' | 'masterLanesCollapsed'> {
  if (!doc) return { masterEnvelope: state.masterEnvelope, masterAutomation: state.masterAutomation, masterLanes: state.masterLanes, masterLanesCollapsed: state.masterLanesCollapsed };
  const lanes = keepLaneView(doc.lanes, state.masterLanes) ?? [];
  return {
    masterEnvelope: doc.envelope,
    masterAutomation: doc.automation,
    masterLanes: lanes,
    // The panel's fold is the view: kept as it is
    masterLanesCollapsed: state.masterLanesCollapsed,
  };
}

/** A saved revision no document has */
const NEVER_SAVED = -1;

/** Whether the project is not the one last saved (see `revision`) */
export function hasUnsavedChanges(state: Pick<TracksState, 'revision' | 'savedRevision'>): boolean {
  return state.revision !== state.savedRevision;
}

/** An edit: the document gets a revision of its own. `pushed` = the one it
 *  replaces went onto the undo stack (its revision goes beside it) */
function newRevision(state: TracksState, pushed: boolean): Pick<TracksState, 'revision' | 'revisionCounter' | 'pastRevisions' | 'futureRevisions'> {
  const revision = state.revisionCounter + 1;
  return {
    revision,
    revisionCounter: revision,
    pastRevisions: pushed ? [...state.pastRevisions, state.revision].slice(-MAX_UNDO_HISTORY) : state.pastRevisions,
    futureRevisions: [],
  };
}

// Reducer
/** Every selection that is not a lane's lets the selected lane go
 *  (2026-12-16). A time selection being CLEARED is not a selection. */
const LETS_LANE_GO = new Set<TracksAction['type']>([
  'SELECT_TRACK', 'SET_SELECTED_TRACKS',
  'SELECT_CLIP', 'SELECT_CLIPS', 'SELECT_CLIP_RANGE', 'TOGGLE_CLIP_SELECTION',
  'SET_SELECTED_LABELS', 'TOGGLE_LABEL_SELECTION',
  'DESELECT_AUTOMATION_LANE',
]);

/**
 * THE SELECTED AUTOMATION LANE around everything else (2026-12-16): select
 * one (its track is selected and focused with it), and let it go on any
 * other selection. Not an edit — it never reaches the undo wrapper below.
 */
export function tracksReducer(state: TracksState, action: TracksAction): TracksState {
  if (action.type === 'SELECT_AUTOMATION_LANE') {
    const { trackIndex, laneId } = action.payload;
    // THE MASTER'S (2026-12-16): it is no track, so no track is selected
    // with it — and a Delete after its last lane has no track to take
    if (trackIndex === MASTER_LANES) {
      if (!state.masterLanes.some((l) => l.id === laneId)) return state;
      return { ...state, selectedTrackIndices: [], selectedLane: { trackId: MASTER_LANE_TRACK_ID, laneId } };
    }
    const track = state.tracks[trackIndex];
    if (!track?.automationLanes?.some((l) => l.id === laneId)) return state;
    return { ...state, selectedTrackIndices: [trackIndex], focusedTrackIndex: trackIndex, selectedLane: { trackId: track.id, laneId } };
  }
  const next = tracksReducerInner(state, action);
  if (!next.selectedLane) return next;
  // A lane that has GONE takes the selection with it for good (2026-12-16):
  // lane ids are reused, so a pair left behind would select the next lane
  // made on that track. A track that is merely away (an undo) keeps it.
  const picked = next.selectedLane;
  if (picked.trackId === MASTER_LANE_TRACK_ID) {
    if (!next.masterLanes.some((l) => l.id === picked.laneId)) return { ...next, selectedLane: null };
  } else {
    const home = next.tracks.find((t) => t.id === picked.trackId);
    if (home && !home.automationLanes?.some((l) => l.id === picked.laneId)) return { ...next, selectedLane: null };
  }
  const letsGo = LETS_LANE_GO.has(action.type) || (action.type === 'SET_TIME_SELECTION' && action.payload !== null);
  return letsGo ? { ...next, selectedLane: null } : next;
}

function tracksReducerInner(state: TracksState, action: TracksAction): TracksState {
  if (action.type === 'REPLACE_STATE') return action.payload;
  // A save also ends the undo step in progress: the next edit is a step of
  // its own, so undoing it returns to the saved document
  if (action.type === 'MARK_SAVED') {
    if (state.savedRevision === state.revision && state.lastUndoCoalesceGroup === null) return state;
    return { ...state, savedRevision: state.revision, lastUndoCoalesceGroup: null, lastUndoTimestamp: null };
  }
  if (action.type === 'MARK_UNSAVED') return state.savedRevision === NEVER_SAVED ? state : { ...state, savedRevision: NEVER_SAVED };
  // UNDO / REDO swap the `tracks` array against the past/future stacks
  // without touching the rest of the state (selection, focus, playhead
  // stay where the user left them).
  if (action.type === 'UNDO') {
    if (state.past.length === 0) return state;
    const previousTracks = state.past[state.past.length - 1];
    return {
      ...state,
      tracks: keepTrackView(previousTracks, state.tracks),
      past: state.past.slice(0, -1),
      future: [state.tracks, ...state.future].slice(0, MAX_UNDO_HISTORY),
      ...withMasterDoc(state, state.pastMaster[state.pastMaster.length - 1]),
      pastMaster: state.pastMaster.slice(0, -1),
      futureMaster: [masterDocOf(state), ...state.futureMaster].slice(0, MAX_UNDO_HISTORY),
      revision: state.pastRevisions[state.pastRevisions.length - 1] ?? state.revision,
      pastRevisions: state.pastRevisions.slice(0, -1),
      futureRevisions: [state.revision, ...state.futureRevisions].slice(0, MAX_UNDO_HISTORY),
      lastUndoCoalesceGroup: null,
      lastUndoTimestamp: null,
    };
  }
  // THE UNDO GESTURE BRACKET (2026-10-14): BEGIN snapshots the tracks;
  // every undoable action until END applies without its own history
  // entry; END pushes the one snapshot (if anything changed); CANCEL
  // puts the snapshot back and pushes nothing. Built for the Fades
  // dialog's live preview — one undo step for a dialog's worth of edits,
  // and Cancel is a real cancel — usable by any dialog that previews.
  if (action.type === 'BEGIN_UNDO_GESTURE') {
    if (state.undoGesture) return state;
    return { ...state, undoGesture: state.tracks, undoGestureMaster: masterDocOf(state), lastUndoCoalesceGroup: null, lastUndoTimestamp: null };
  }
  if (action.type === 'END_UNDO_GESTURE') {
    if (!state.undoGesture) return state;
    const gestureMaster = state.undoGestureMaster ?? masterDocOf(state);
    const changed = state.tracks !== state.undoGesture || !sameMasterDoc(gestureMaster, state);
    return {
      ...state,
      undoGesture: null,
      undoGestureMaster: null,
      past: changed ? [...state.past, state.undoGesture].slice(-MAX_UNDO_HISTORY) : state.past,
      future: changed ? [] : state.future,
      pastMaster: changed ? [...state.pastMaster, gestureMaster].slice(-MAX_UNDO_HISTORY) : state.pastMaster,
      futureMaster: changed ? [] : state.futureMaster,
      ...(changed ? newRevision(state, true) : {}),
    };
  }
  if (action.type === 'CANCEL_UNDO_GESTURE') {
    if (!state.undoGesture) return state;
    return {
      ...state,
      tracks: keepTrackView(state.undoGesture, state.tracks),
      ...withMasterDoc(state, state.undoGestureMaster ?? undefined),
      undoGesture: null,
      undoGestureMaster: null,
    };
  }
  if (action.type === 'REDO') {
    if (state.future.length === 0) return state;
    const nextTracks = state.future[0];
    return {
      ...state,
      tracks: keepTrackView(nextTracks, state.tracks),
      past: [...state.past, state.tracks].slice(-MAX_UNDO_HISTORY),
      future: state.future.slice(1),
      ...withMasterDoc(state, state.futureMaster[0]),
      pastMaster: [...state.pastMaster, masterDocOf(state)].slice(-MAX_UNDO_HISTORY),
      futureMaster: state.futureMaster.slice(1),
      revision: state.futureRevisions[0] ?? state.revision,
      pastRevisions: [...state.pastRevisions, state.revision].slice(-MAX_UNDO_HISTORY),
      futureRevisions: state.futureRevisions.slice(1),
      lastUndoCoalesceGroup: null,
      lastUndoTimestamp: null,
    };
  }

  // A time selection selects the tracks it spans: a payload carrying row
  // scope (`tracks` — every canvas drag gesture) mirrors that scope into
  // selectedTrackIndices. An explicitly EMPTY scope mirrors too (the
  // user cmd+clicked every spanned track out — ruler-only selection, no
  // tracks selected). Only a scope-LESS payload (tracks undefined —
  // programmatic, e.g. the macro engine's Select Time) leaves track
  // selection alone; it then feeds scope resolution as the fallback
  // (see utils/timeSelectionScope.ts).
  if (action.type === 'SET_TIME_SELECTION' && action.payload?.tracks) {
    return {
      ...innerReducer(state, action),
      selectedTrackIndices: [...action.payload.tracks].sort((a, b) => a - b),
    };
  }

  // Snapshot the current tracks before running the reducer if this is an
  // undoable action. We only push to `past` when the reducer actually
  // mutates tracks (checked below).
  const before = state.tracks;
  let next = innerReducer(state, action);
  // Overlap z-order invariant (see utils/clipZOrder.ts): in every
  // edge-overlapping pair the right-most clip stacks on top; containment
  // pairs keep their move-controlled order. Enforced here — the one
  // funnel every tracks change passes through — and identity-preserving,
  // so unaffected actions return the same tracks reference.
  if (next.tracks !== before) {
    const normalized = normalizeTracksZOrder(next.tracks);
    if (normalized !== next.tracks) next = { ...next, tracks: normalized };
  }
  // Focus invariant (see utils/trackFocus.ts): a folder header, or a
  // child hidden in a collapsed folder, never holds focus. Enforced here
  // — the one funnel — so arrow keys, canvas clicks, grouping and delete
  // all agree without each knowing the rule. Identity-preserving.
  const focusable = resolveFocusedTrack(next.tracks, next.focusedTrackIndex, state.focusedTrackIndex);
  if (focusable !== next.focusedTrackIndex) next = { ...next, focusedTrackIndex: focusable };
  if (UNDOABLE_ACTIONS.has(action.type) && (next.tracks !== before || masterDocChanged(next, state))) {
    // Inside an undo gesture the entry is the gesture's, pushed at END
    if (state.undoGesture) return next;
    const group = UNDO_COALESCE_GROUP[action.type] ?? null;
    const now = Date.now();
    const withinTimeout =
      state.lastUndoTimestamp !== null
      && now - state.lastUndoTimestamp < COALESCE_TIMEOUT_MS;

    // Same-group continuation (e.g. mousemove during a drag).
    const sameGroupGesture =
      group !== null && group === state.lastUndoCoalesceGroup && withinTimeout;

    // APPLY_CLIP_PLACEMENT settles a clip-drag in progress, so it should
    // coalesce with the gesture; but as a standalone (split tool) it
    // gets its own entry.
    const settlesClipDrag =
      action.type === 'APPLY_CLIP_PLACEMENT'
      && state.lastUndoCoalesceGroup === 'clip-drag'
      && withinTimeout;

    const continuesGesture = sameGroupGesture || settlesClipDrag;
    // After settling, clear the group so the next gesture starts fresh.
    const nextGroup = action.type === 'APPLY_CLIP_PLACEMENT' ? null : group;

    if (continuesGesture) {
      return {
        ...next,
        future: [],
        futureMaster: [],
        // a further step of the same gesture: no new undo entry, but a
        // document that is not the one before it
        ...newRevision(state, false),
        lastUndoCoalesceGroup: nextGroup,
        lastUndoTimestamp: now,
      };
    }
    return {
      ...next,
      past: [...state.past, before].slice(-MAX_UNDO_HISTORY),
      future: [], // new edit invalidates any redo stack
      pastMaster: [...state.pastMaster, masterDocOf(state)].slice(-MAX_UNDO_HISTORY),
      futureMaster: [],
      ...newRevision(state, true),
      lastUndoCoalesceGroup: nextGroup,
      lastUndoTimestamp: now,
    };
  }
  return next;
}

function innerReducer(state: TracksState, action: TracksAction): TracksState {
  // Pure domain routing. Every action is mapped to exactly one domain by
  // ACTION_DOMAIN (compiler-enforced exhaustive); each domain owns its slice
  // of the reducer logic in ./reducers/. The 'history' domain's UNDO/REDO are
  // handled by the outer tracksReducer before this runs and never reach here;
  // only RESET_STATE does.
  switch (ACTION_DOMAIN[action.type]) {
    case 'selection': return selectionReducer(state, action);
    case 'view': return viewReducer(state, action);
    case 'recording': return recordingReducer(state, action);
    case 'effects': return effectsReducer(state, action);
    case 'midi': return midiReducer(state, action);
    case 'tracks': return tracksDomainReducer(state, action);
    case 'clips': return clipsReducer(state, action);
    case 'envelope': return envelopeReducer(state, action);
    case 'master': return masterTrackReducer(state, action);
    case 'automation': return automationReducer(state, action);
    case 'history': return action.type === 'RESET_STATE' ? initialState : state;
    default: return state;
  }
}

// Context

// Provider
