# Master track row — design

2026-12-14. Branch to come off `feat/plot-spectrum-parity`'s base (master).

## Intent

A **master row** in the track list: a header that stays in view, and a lane
holding one **master volume automation** line for the whole mix — fade the
whole song out, duck everything under a voice-over — heard in playback and
in exports.

The real build promises this and has not built it: its Add new track popup
ends with a "Show master track" checkbox whose code comment says "Currently
doesn't do anything" (`AddNewTrackPopup.qml`). The prototype already has the
signal path — a master effect chain that is heard, a master volume, a master
meter, the gold `accent.secondary` token reserved "for master track" — but
nothing draws a track for it.

## Goals

- A master row PINNED TO THE BOTTOM of the track area (approach A, chosen),
  outside the vertical scroll, so it is always visible.
- Its HEADER: the name "Master" in the master gold, a volume slider, the
  master's stereo meter, an Effects button, a ⋯ menu.
- Its LANE: one volume automation line over project time, edited the way a
  clip's volume line is.
- The automation is HEARD in playback and APPLIED to mixdown exports.
- ONE MASTER VOLUME everywhere: the row's slider, the toolbar's Playback
  meter knob and the mixer's Master column show and move the same value.

## Non-goals (v1)

- Selecting the row, time selections on it, clips on it, copy / paste on it.
- Master pan, mute, solo.
- Automation of anything but volume; automation on ordinary tracks.
- Keyboard editing of automation points (clip envelopes have none either).
- Saving the master VOLUME (it is session state today and stays so).

## Anti-goals

- The master must never behave like a track it isn't: no clip can land on
  it, no track operation (delete, duplicate, move, group, select all,
  arrow-key track navigation, ⌘A) may touch or count it.
- Showing or hiding the row must not move any track or change any edit.
- A second envelope editor. The lane reuses the clip envelope's parts.

## Approaches (decided)

- **A. Pinned to the bottom of the track area** — chosen. Always visible;
  Pro Tools' and Logic's place; the mixer's Master is its last column too;
  the ruler and the first track stay together.
- B. Pinned to the top under the ruler (REAPER's place) — pushes every track
  down and parts the ruler from the first track.
- C. The last row of the scrolling list with a sticky header — its lane
  scrolls away with the tracks, so it is not reliably in view.

## The design

### Showing it

- Off by default, as in the real build.
- Doors: a "Show master track" CHECKBOX at the foot of the side panel's
  Add new flyout (after a divider, the real build's place; the flyout stays
  open after a pick, as it does for track types); Tracks › Show master track,
  checkable (so the command palette lists it — the command registry already
  has `show-master-track`); and Hide master track in the row's ⋯ menu.
- Remembered PER PROJECT (saved with it), not a preference.
- Not an undo step (a view change).
- HIDDEN AUTOMATION STILL PLAYS (2026-12-15, the user's choice: hiding is a
  view change) — and the window says so: while the row is hidden and the
  curve has points, a slim strip (20px) sits where the row would be, with the
  gold top line, "Master volume automation is on" and a Show button that
  shows the row. Playback and mixdown never read `showMasterTrack`. (The
  strip is my call for the sign's form.)

### Layout

- The row is one row across all three columns, outside each column's
  vertical scroller, at the bottom: the side panel (after its scrolling
  list), the canvas column (under the canvas scroller) and the vertical
  ruler column (under the ruler panel). Same height in all three.
- Its LANE scrolls HORIZONTALLY with the canvas (it follows the canvas's
  scrollLeft) and never vertically.
- A 1px line in the master gold along the row's top edge separates it from
  the tracks.
- HEIGHT: resizable by its top edge (drag, double-click resets), default
  114 (a track's), floor 44 (a track's). Not on the undo chain (track height
  isn't). Remembered per project with the show flag.
- The playhead line runs through the lane. Time selection, loop region and
  snap guidelines do not draw in it in v1.
- The vertical ruler cell for the row is blank in v1.

### The header

- Uses `TrackControlPanel`'s look so it sits in the list's family, with the
  master gold as its colour and "Master" as its name (not renamable).
- Volume slider and stereo meter: the master volume and the master meter
  levels (`useMasterMeter`).
- Effects button: opens the effects panel on its Master section.
- ⋯ menu: Track height ▸ (Collapse · Expand · Reset height), Hide master
  track.
- No mute, solo, pan, track menu items that act on tracks.
- KEYBOARD: the header's controls are a Tab stop after the track list (F6's
  track stop unchanged); arrow-key track navigation, focus rules and
  `focusedTrackIndex` never land on it — it has no track index.

### The lane

- One envelope, `EnvelopePoint { time, db }` with `time` in ABSOLUTE PROJECT
  SECONDS (a clip's is clip-relative). Empty = flat 0 dB. Before the first
  point it holds the first point's value; after the last, the last's.
  Interpolation is linear in dB, as clip envelopes (`getEnvelopeGainAtTime`).
- Edited with `EnvelopeInteractionLayer` spanning the lane (x = the canvas's
  content offset, width = the canvas content width, duration = that width in
  seconds), and drawn with `EnvelopeOverlay` — the clip envelope's parts,
  rules (click near the line adds, click a point deletes, drag moves and
  eats, snap to points within 0.05 s) and dB scale (−60…+12, −∞ at the
  bottom).
- GATED BY THE ENVELOPE TOOL like clip envelopes (`envelopeMode`): editable
  and points shown while it is on; while off, the line still draws (it is
  what the row is for) in the clip envelope's idle look, and the lane takes
  no pointer.
- The lane's background is the empty-lane colour, tinted toward the master
  gold so it reads as not-a-track.

### State, undo, saving

- `TracksState` gains `masterEnvelope: EnvelopePoint[]` (absolute seconds),
  `showMasterTrack: boolean` and `masterTrackHeight: number`.
- Envelope edits are a new reducer action on the UNDO chain, coalesced per
  drag like `UPDATE_CLIP_ENVELOPE_POINTS` ('envelope-drag'), and they count
  as an unsaved change (`revision`). The undo snapshot today restores
  `tracks` only — it must restore `masterEnvelope` too. Show / height are
  not undoable.
- Saved with the project everywhere `masterEffects` is: the project file
  manifest (an optional field; an older file reads as none, hidden, 114), the
  IndexedDB draft, the autosave, the cloud save, the project tab swap, and
  the project load paths.

### Audio

- A dedicated MASTER GAIN node after the master effects and BEFORE the
  master meter carries master volume × automation. The Destination's own
  volume stays at 0 dB. (Today master volume is the Destination's volume,
  after the master meter, so the meter does not show it — this fixes that.
  The Spectrum analyzer's master tap then hears what plays.)
- Playback follows the curve in project time at any play-at-speed, through
  seeks and loop wraps; points edited during playback take effect without
  restarting.
- MIXDOWN (export) multiplies the mixed result by the automation curve in
  project time. It does not apply the master volume (the fader is a playback
  level; mixdown applies no track gain today either). `exportClip` (one
  clip) and the spectrum readers are not affected.

- NO MASTER BUS is built: master effects stay spliced into each track's
  chain as today; the tracks' outputs (after their meters) are summed into
  the new master gain, ahead of `masterMeter`.
- The FILE BROWSER'S PREVIEW keeps the master fader and never takes the
  automation (it is off the transport): it goes through its own gain at the
  master volume, now that the Destination stays at 0 dB.

### The mixer and the toolbar

- THE MASTER VOLUME KEEPS ITS DOMAIN, 0..1 linear with 1 = 0 dB (no boost).
  The toolbar knob is unchanged; the row's slider uses the same mapping as
  the knob; the mixer's Master column gets volume and the master meter, its
  fader CAPPED AT 0 dB (dB ↔ 0..1), so it stops showing a dead default. All
  three move one value.

### Edits that move time

- The automation is in project time and STAYS PUT under every track edit,
  ripple cut and close-gap-on-all-tracks included (the anti-goal: no track
  operation touches the master). Known v1 gap: a ripple delete before a
  fade-out leaves the fade where it was.

### Unsaved changes

- Showing, hiding and resizing the row do not mark the project unsaved and
  are not undoable — as track heights. They are written whenever the project
  is next saved.

## Left to the builder

- How the engine schedules the curve (parameter ramps re-planned on play,
  seek, loop wrap, speed change and edits; or a per-frame update) — the
  requirement is the behaviour above, and that a −∞ point reaches silence.
- Where exactly the pinned row's element lives in EditorLayout and
  TrackControlSidePanel, and how the three columns share its height.
- Whether the header is `TrackControlPanel` with a master variant or a
  sibling component.
- Test placement and the test split.

## My calls, for review

- The lane is blank of time selection / loop / guidelines in v1.
- Height and show flag saved per project; master volume stays unsaved.
- Mixdown applies the automation but not the master fader.
- The master meter moves after the master gain, so it reads the fader too.
- Master volume stays 0..1 (no boost); the mixer's Master fader is capped
  at 0 dB.
- Automation stays put under ripple edits (a known v1 gap).
- Show / hide / resize do not mark the project unsaved.
- Hidden automation's sign is a 20px strip in the row's place with a Show
  button.
- No master bus; the file preview keeps the master fader, not the curve.
