# Automation lanes — design

Status: draft for review, 2026-12-15. Supersedes the "lane" half of
`2026-12-14-master-track-row-design.md`; the master row's header, mute, fx,
meter and engine gain stand.

**Every DECIDE below is now PICKED (2026-12-15, "just pick something and we
can revisit once we see it"):** each takes its **Proposal**, to be revisited
once it can be seen and used. The picks, in one place:

| | Pick |
|---|---|
| 0 | Timeline automation on audio tracks **and** the master |
| 1 | *Add automation lane* in the track's ⋯ menu adds an EMPTY lane; its header picks the parameter. As many lanes as you like, two of one parameter being views of one curve (built 2026-12-15, the user's correction twice over) |
| 2 | Lanes always editable, the clip envelope's gestures, no tool |
| 3 | The header control follows the automation and is dimmed while a lane has points |
| 4 | Never follows clip moves; follows time-range edits (built after the lanes) |
| 5 | Volume and Pan (built; the engine got a panner for it, see DECIDE 5) |
| 6 | A range carries the automation of the tracks it spans (built after the lanes) |

## Intent

Timeline automation — a volume line that belongs to the timeline, not to a
clip — needs a surface of its own. The first attempt put the master's volume
line in the master row's lane and made it editable only while the **Clip
envelope** tool was on. That tied two different kinds of automation to one
switch. Turning the tool on to shape a clip also armed the master lane, and a
click meant for one could land on the other. You could not touch the master
line without putting every clip's envelope in play around it. That breaks the
clip automation workflow, and patching it would still leave one switch doing
two jobs.

The fix is a rule, not a patch:

> **A clip envelope lives on the clip. Timeline automation lives in a lane.**

Two surfaces that never overlap. A lane holds nothing but its line, so it
needs no tool. The Clip envelope tool goes back to meaning clips and only
clips. The master is then no longer a special case: it is a track header with
a volume lane, like any track can have.

## Why lanes

Every major DAW separates the two tiers and gives each its own surface:

| | On the clip | On the timeline |
|---|---|---|
| Pro Tools | clip gain line | track automation lanes |
| Logic | region gain / region automation | track automation lanes |
| REAPER | take envelopes | track envelope lanes |
| Ableton | clip envelopes | arrangement automation lanes |

The pair is understandable in all of them because you can always see which
surface you are on. Without separate surfaces, two volume lines are a puzzle.
With them, they are two clearly labelled tools.

## Goals

- Timeline automation on any audio track and on the master, added per
  parameter from the track header, heard in playback and export.
- The clip envelope workflow unchanged: same tool, same gestures, same
  meaning, never armed by anything else.
- Lanes read as part of their track: same three columns (header, canvas,
  vertical ruler), same row metrics, same collapse and height rules.
- One lane component for tracks and the master.

## Non-goals (v1)

- Automating effect parameters (the picker is built to take them later). See **DECIDE 5**.
- Automation recording modes (touch, latch, write).
- Automation on label, MIDI or group (folder) rows.
- Converting between clip envelopes and lane automation.

## Anti-goals

- Any mode or tool that makes one kind of automation editable by switching
  on the other.
- A lane that can drift out of line with its track in any column.
- A second copy of the row-height rule. See *Layout*.
- A volume line on screen with no label saying which kind it is.

## The model

**Clip envelope** (exists): points relative to the clip's start, stored on
the clip, moving with it. Edited with the Clip envelope tool, drawn inside the
clip body. Unchanged by this design.

**Lane automation** (new): points in absolute project seconds, stored on the
track (`Track.automation.volume: { time, db }[]`) or on the master
(`TracksState.masterEnvelope`, which already exists). It stays put when clips
move. It is drawn and edited only in its lane.

**What you hear:** clip envelope × track lane × track volume, then the mix ×
master lane × master volume. The engine already has the master half; the track
half is the same scheduling per track (`masterAutomation.ts` →
`scheduleMasterGain` generalises to a per-track gain node).

## Showing lanes

A lane sits **directly under its track, in all three columns**: a slim lane
header in the header column, the line in the canvas, and the lane's dB scale
in the vertical ruler column (`EnvelopeDbRuler`, already built for the
master).

**The lanes extend the track header (built 2026-12-15, the user's call after a
visual pass: "the automation lane really ought to be PART of the track header.
So it becomes an EXTENDED track header").** In the header column a track with
lanes is one card: the header, then a row per lane inside it, divided by the
card's own 1px seam. The track's colour edge, its idle / hover / selected tone
and its focus frame run the card's full height. The canvas and the ruler use
the same 1px seam (never a bright line, never the 2px gap between tracks) and
take the track's selected tone.

**Effect parameters (built 2026-12-15, "Now give me effect parameters").** A
lane's Dropdown lists Volume, Pan, then each effect on the track with its
parameters ("Reverb: Wet/Dry"). A lane on one is drawn on that parameter's own
range, the maximum at the top, and rests at the parameter's own value. Only
the Reverb's Wet/Dry is heard; the other parameters are stored and drawn. The
Compressor's and Limiter's parameter lists and ranges were written from
memory and are to be checked against the build.

**Decided — the way in (2026-12-15, the user's original idea):** the track
header has an **Add automation** action. It opens a **parameter picker**, and
picking a parameter adds a lane for it under the track. A track can have
several lanes, **one per parameter**.

What follows from that:
- **The picker** lists the track's automatable parameters, grouped: the
  track's own (Volume, Pan), then each effect in its chain with its
  parameters, when effects become automatable (DECIDE 5). A parameter that
  already has a lane is shown checked, and picking it again reveals or
  focuses that lane rather than adding a second one.
- **Removing a lane:** from the lane header (its menu: *Remove lane* — with a
  confirmation, or an undoable step, if the lane has points), and by
  unticking it in the picker. **Proposal:** removing deletes the automation
  and is undoable; *hiding* a lane keeps it. These are two different actions
  and both need to exist.
- **Hiding and showing:** a track whose lanes are hidden still shows that it
  has automation (a lit state on the Add automation control, or a count), and
  the picker is how you get them back. **Proposal:** the track menu also has
  **Show automation / Hide automation** for all of a track's lanes at once.
- **Lane order:** in the order added. **Proposal:** draggable within the
  track later, not in v1.
- **The master** gets the same action on its header. Its picker lists Volume
  in v1, then the master effects' parameters when those are automatable.

**DECIDE 1 — where the action sits on the header.** The header is tight. At
the collapsed height a track is one row (name · M · S · ⋯) and the master one
row (name · M · fx · ⋯). Options:
- (a) a small button in the header row beside fx / the Effects button, at
  every height (as the master's fx is);
- (b) only in the track's ⋯ menu (*Add automation ▸ Volume, Pan, …*), the
  picker being a submenu;
- (c) a button on taller headers and the menu item at every height.

**Proposal:** (c). The menu works at every height and is the keyboard and
screen-reader route. The button is the visible, discoverable one wherever
there is room for it. The picker is the same list in both: a flyout from the
button, a submenu in the menu.

**Lane header:** parameter name ("Volume", "Pan"), the current value at the
playhead, a menu (Remove lane, Hide lane), and a **bypass** (play the track as if it had no automation, without deleting
any). Its own height, resized like a track's. It collapses with its track and
hides inside a collapsed group.

## Editing in a lane

**DECIDE 2 — the editing model.** Options:
- (a) always editable: the lane holds nothing else, so a click means the line;
- (b) editable only while a lane-level mode is on.

**Proposal:** (a). A mode is what caused the clash we are fixing. The gestures
are the clip envelope's exactly — click near the line to add a point, drag to
move (eating the points passed over), click a point to delete it — so there is
one set to learn, on two surfaces. A plain click on the lane away from the
line parks the playhead, as on a track.

## The track's volume control and the automation

**DECIDE 3 — what the header's control does once its parameter has a lane with points** (the volume slider for Volume, the pan knob for Pan).
Options:
- (a) **read only:** during playback the slider follows the automation and is
  dimmed while automation is on; to change the level, edit the line;
- (b) the slider sets an **offset** on top of the automation (REAPER's trim);
- (c) moving the slider writes points (touch / latch) — out of v1 scope.

**Proposal:** (a) for v1. It is honest — the slider shows what you hear —
and it adds no new concept. It is also how the master's toolbar knob and the
mixer should behave. (b) is attractive once people automate whole mixes, but
it is a second number on every track.

## Edits that move time

**DECIDE 4 — does lane automation follow edits?**
- Moving or duplicating clips: **Proposal: never.** Lane automation belongs
  to the timeline, not the clips (Pro Tools' "automation follows edit" off).
- Time-range edits (cut, delete, ripple, paste, split-delete of a range on a
  track): **Proposal: yes, on the tracks in the range.** A cut removes the
  automation in the range and closes the gap where audio closes it. A paste
  brings copied automation with it. Otherwise ripple edits leave the line
  stranded against audio that has moved.
- The master lane: follows **only** edits that span every track (a whole-
  project ripple); otherwise it stays put. The current master-row rule is
  that it never moves, which suits v1 if this is too much.

## Parameters

**DECIDE 5 — what the picker offers in v1.** The picker makes parameters a
list, so the question is how long it is on day one. Options:
- (a) Volume only, the picker shown anyway so the model is in place;
- (b) Volume and Pan;
- (c) Volume, Pan and effect parameters.

**Built (2026-12-15): Volume, with Pan in the picker dimmed.** Picked (b),
then found while building: the engine has NO pan at all — the track
header's pan knob never reaches the audio — so a Pan lane would draw a line
nothing plays. Pan becomes a lane the day the engine gets a panner. **Later the same day
("I should be able multiple lanes") it did:** each track has a panner, the
knob reaches it, and a Pan lane (linear, L at the top) stacks under the
Volume lane.

**Proposal (as written before the build):** (b). Volume and pan are the track's own controls and reuse
the lane, scale and engine work almost entirely; pan needs its own ruler
scale (L–C–R) and its own engine node. Effect parameters (c) need the
effects to be a real per-track chain the engine can address by parameter,
plus a scale per parameter type. That is a project of its own, and the picker
is built so it can grow into it without changing.

## Navigation, focus and selection

- A lane **belongs to its track and is never a track itself**: ⌘A, Delete
  track, Duplicate, Move track, track arrow-stepping and the "track I'm on"
  resolution all skip it. This is the rule the master header already needed:
  it is drawn by the track header but carries no `data-track-panel-index`.
- **Keyboard:** a lane is reached from its track (proposal: ↓ from the track
  steps into its open lanes before the next track, the way a group's
  children are reached). On a focused lane, keys add a point at the playhead
  and nudge the nearest point, mirroring the fade handles' focus model.
  Exact keys to be decided with the shortcut map.
- **F6:** lanes are part of the track list's stop, not a stop of their own.
- **Time selection:** **DECIDE 6.** Does a range across a track include its
  open lanes (so copy and cut carry automation), or are lanes outside time
  selection in v1? **Proposal:** a range includes the lanes of the tracks it
  spans whether they are open or not, which is consistent with *Edits that
  move time*.

## Layout — the main engineering risk

Every vertical position in the editor (canvas row y, header panel, vertical
rulers, fit-to-height, group collapse and the drag-reorder preview) goes
through one rule in core: `effectiveRowHeight` / `rowGapAfter` in
`packages/core/src/utils/coordinates.ts`, with `yToTrackIndex` and
`trackIndexToY` built on it. A fourth private copy of that rule is how folder
rows once broke every time-selection click.

Lanes must enter **that** rule: a track's row is its own height plus its open
lanes' heights. They must not enter as extra rows bolted on in each column.
Concretely:
- core gains the lane heights in the row computation, and every column reads
  them from there;
- hit-testing distinguishes "in the track" from "in its lane N" (a new result
  from the y → row lookup, not a new lookup);
- group collapse, Fit to height, Collapse / Expand / Reset and the blow-up
  (⌥⌘F) decide whether lanes count. **Proposal:** lanes keep their height
  when the track is resized, collapse with the track, and are left out of
  Fit's share (they are not audio).

This is the bulk of the work and the place it can go wrong. It needs an
exhaustive test in core, like the group-landing one, that every column agrees
on every lane's y.

## The master

The master row becomes **the master track header + its volume lane**, built
from the same lane component as the tracks. What exists today maps onto it:
- the header (the track header with no Solo or pan, fx beside M, the gold
  colour edge, mute) stays;
- the lane's line and `EnvelopeDbRuler` stay, moved into the lane component;
- the lane is edited by the lane rules above, **not** by the Clip envelope
  tool;
- the "Master volume automation is on" strip becomes the general "this track
  has hidden automation" sign.

Because the master has no clips, it exercises the lane header, editing,
engine scheduling, saving and undo without touching the row-height rule. That
makes it the right first build.

## Undo, saving, unsaved changes

- A lane edit is one undoable step (a drag coalesces), on the same chain as
  clip edits. The master already does this with parallel stacks. Track lanes
  live on `Track`, so they ride the tracks snapshot with no new stacks.
- Lane automation is saved with the project (file, draft, autosave, cloud), a
  −∞ point written as `null` as the master's is.
- An automation edit is an unsaved change. Showing, hiding or resizing a lane
  is not (it is the view), as track height is not.

## Product risk

Audacity users know volume as **clip envelopes**. Track automation is a real
step towards a DAW, and it asks people to understand two kinds of volume
line. Lanes are what keep that bearable: each line is on a surface that says
what it is. It is still a decision about Audacity's scope as much as about
design. **DECIDE 0: do we want timeline automation at all,** or only the
master's? If only the master's, the lane component still applies, and the
row-height work is deferred until tracks get lanes.

## Sequencing (proposal)

1. **Decouple the master now:** take master automation off the Clip envelope
   tool. Either pull the lane's editing out of this branch, or make the
   master lane always editable as a stand-in. Nothing ships that arms both.
2. **Lane component + the master's lane:** Add automation and its picker on
   the master's header, lane header (name, value, menu, bypass),
   always-editable line, `EnvelopeDbRuler`, hidden-automation sign.
3. **Engine:** per-track gain automation (generalise the master's scheduling),
   mixdown.
4. **Track lanes:** the row-height rule in core, the three columns, hit-testing,
   collapse / fit / groups, with the exhaustive layout test.
5. **Edits that move time** (once DECIDE 4 is settled), then keyboard and
   time-selection (DECIDE 6).

## Left to the builder

- The lane header's exact look and heights, within the track header's
  family.
- The Add automation control's glyph and its "has hidden automation" state.
- Lane default height and limits (proposal: the master row's 64 default, 58
  minimum).
- Status-bar lines for the lane and its controls.

## Where things stand on `feat/master-track-row`

Built and committed: the master row (header via the track header, mute, fx,
meter, 64px default), the engine's master gain with automation scheduling and
mixdown, `masterEnvelope` state with undo and saving, `EnvelopeDbRuler`, and
the lane drawn like an empty track lane. **Wrong and to be changed by step 1:**
the lane's line is editable only while the Clip envelope tool is on.
