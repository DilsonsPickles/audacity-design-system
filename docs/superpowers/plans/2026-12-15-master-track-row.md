# Master Track Row Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A master row pinned to the bottom of the track area — a header that stays in view and a lane holding one master volume automation line, heard in playback and applied to mixdown exports.

**Architecture:** The automation is project state (`TracksState.masterEnvelope`, absolute seconds) on the undo chain, saved wherever `masterEffects` is. The engine gains a real master gain node (volume × automation) before the master meter; its curve maths is a pure module shared by playback scheduling and mixdown. The UI is a pinned row in three columns (side panel footer, a lane under the canvas scroller, a blank cell under the vertical rulers) built from the clip envelope's own parts.

**Tech Stack:** React 18/19, TypeScript, Tone.js, Vitest + jsdom + Testing Library, pnpm monorepo (tsup packages).

**Spec:** `docs/superpowers/specs/2026-12-14-master-track-row-design.md` (approved 2026-12-15)

## Global Constraints

- Branch off `master` as `feat/master-track-row`, then cherry-pick the spec and plan commits from `feat/plot-spectrum-parity` onto it (the row does not depend on that branch's work); commit after each task; never commit on master; push only when the user says so.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.
- Gates before every commit: `pnpm --filter @audacity-ui/sandbox test`, `pnpm --filter @audacity-ui/components test`, `npx tsc --noEmit` in each package touched, `node scripts/check-any.mjs` from the root. Every `any` needs `// justified: <reason>`.
- After editing `packages/components` or `packages/audio`, run `pnpm build` in that package — the sandbox imports both from `dist`.
- Tests: `afterEach(cleanup)`, query from the render's `container` (menus portal to `document`), `fireEvent` not `userEvent`, `act(() => el.focus())` for focus.
- Master gold = `theme.accent.secondary` (#CC8800). Name "Master", not renamable.
- Envelope point = `{ time: number; db: number }`, master times in ABSOLUTE PROJECT SECONDS; `db` −∞ = silence; interpolation linear in dB; before the first point hold the first value, after the last hold the last; no points = 0 dB.
- Row: off by default; default height 114, floor 44, ceiling 400 (my call — the spec sets none); show / hide / height are NOT undoable and do NOT mark the project unsaved.
- Master volume keeps its domain: 0..1 linear, 1 = 0 dB, no boost.
- Hidden automation still plays and is exported; playback and mixdown never read `showMasterTrack`.
- No master bus; master effects stay spliced per track. The file preview keeps the master volume, never the automation.
- Automation stays put under every track edit (ripple included).
- Product rule text goes in CLAUDE.md "Product rules"; `docs/codebase-map.md` gets the new files.

## Review Focus

1. A −∞ point (dragged to the lane's floor) saved and reopened — JSON writes `-Infinity` as `null`; the reopened curve must still reach silence, not 0 dB or NaN. (Test in Task 2.)
2. Undo after a master edit followed by a clip edit, and vice versa — each ⌘Z undoes exactly its own edit and never puts back the other. (Test in Task 2.)
3. Play started mid-song, inside a fade — the gain at the first sample is the curve's value at the start position, not the first point's and not 0 dB. (Test in Task 1 via `planMasterRamps`.)
4. Arrow-key track navigation, ⌘A, Delete track, Duplicate, Move track with the row shown — none lands on or counts the master. (Test in Task 5.)
5. A loop region with automation in it — each pass hears the curve from the loop start, not a curve that ran on past the loop end. (Test in Task 1 via `planMasterRamps` bounded at the loop end; the loop-wrap replan is checked by hand in Task 4.)

---

### Task 1: The curve maths (audio package)

**Files:**
- Create: `packages/audio/src/masterAutomation.ts`
- Modify: `packages/audio/src/index.ts` (export it)
- Test: `apps/sandbox/src/__tests__/masterAutomation.test.ts` (sandbox tests import `@audacity-ui/audio`'s dist, as `regionMix.test.ts` does)

**Interfaces:**
- Produces:
  - `export interface MasterPoint { time: number; db: number }`
  - `export function masterGainAt(points: MasterPoint[], time: number): number` — linear gain.
  - `export interface MasterRamp { time: number; gain: number }`
  - `export function planMasterRamps(points: MasterPoint[], from: number, to: number): MasterRamp[]` — song-time breakpoints for `[from, to]`: first `{ time: from, gain: masterGainAt(points, from) }`, then every point strictly inside, then `{ time: to, gain: masterGainAt(points, to) }`; sorted by time.
  - `export function applyMasterAutomation(channels: Float32Array[], sampleRate: number, points: MasterPoint[]): void` — in place; sample i at `i / sampleRate` project seconds.

- [ ] **Step 1: Write the failing tests**

```ts
describe('master automation', () => {
  const fade = [{ time: 10, db: 0 }, { time: 20, db: -Infinity }];
  it('no points is 0 dB everywhere', () => { expect(masterGainAt([], 5)).toBe(1); });
  it('holds the first value before and the last after', () => {
    expect(masterGainAt([{ time: 4, db: -6 }, { time: 8, db: 0 }], 0)).toBeCloseTo(10 ** (-6 / 20));
    expect(masterGainAt(fade, 30)).toBe(0);
  });
  it('is linear in dB between points', () => {
    expect(masterGainAt([{ time: 0, db: 0 }, { time: 10, db: -20 }], 5)).toBeCloseTo(10 ** (-10 / 20));
  });
  it('a −∞ point reaches silence and the approach to it is not NaN', () => {
    expect(masterGainAt(fade, 20)).toBe(0);
    expect(Number.isFinite(masterGainAt(fade, 19.9))).toBe(true);
  });
  it('plans from the start position, not the first point (Review Focus 3)', () => {
    const r = planMasterRamps(fade, 15, 40);
    expect(r[0].time).toBe(15);
    expect(r[0].gain).toBeCloseTo(masterGainAt(fade, 15));
    expect(r.map((p) => p.time)).toEqual([15, 20, 40]);
  });
  it('stops at the end it is given — a loop end (Review Focus 5)', () => {
    expect(planMasterRamps(fade, 0, 12).map((p) => p.time)).toEqual([0, 10, 12]);
  });
  it('applies the curve to a rendered buffer', () => {
    const ch = new Float32Array(4).fill(1); // sampleRate 1: t = 0,1,2,3
    applyMasterAutomation([ch], 1, [{ time: 0, db: 0 }, { time: 2, db: -Infinity }]);
    expect(ch[0]).toBe(1); expect(ch[2]).toBe(0); expect(ch[3]).toBe(0);
  });
});
```

- [ ] **Step 2: Run** `cd apps/sandbox && npx vitest run src/__tests__/masterAutomation.test.ts` — Expected: FAIL, `masterGainAt` not exported.
- [ ] **Step 3: Implement the three functions** in `packages/audio/src/masterAutomation.ts`. Between two points interpolate in dB; where either end is −∞ interpolate in linear gain toward 0 (a dB line to −∞ is undefined). Export from `index.ts`. `cd packages/audio && pnpm build` (its `tsc` is known-broken on Tone types; tsup is the build).
- [ ] **Step 4: Run** the test again — Expected: PASS (7).
- [ ] **Step 5: Commit** `feat(audio): master automation curve maths`.

---

### Task 2: State, undo and the saved form

**Files:**
- Modify: `apps/sandbox/src/contexts/TracksContext.tsx` (state, actions, initial state, undo)
- Create: `apps/sandbox/src/contexts/reducers/masterTrackReducer.ts`; route it in `contexts/reducers/domains.ts`
- Create: `apps/sandbox/src/utils/masterTrack.ts`
- Test: `apps/sandbox/src/contexts/__tests__/masterTrack.reducer.test.ts`, `apps/sandbox/src/utils/__tests__/masterTrack.test.ts`

**Interfaces:**
- Consumes: `MasterPoint` (Task 1) — reuse the sandbox's `EnvelopePoint`, same shape.
- Produces:
  - `TracksState.masterEnvelope: EnvelopePoint[]` (initial `[]`), `showMasterTrack: boolean` (false), `masterTrackHeight: number` (114), plus undo stacks `pastMaster: EnvelopePoint[][]`, `futureMaster: EnvelopePoint[][]`, `undoGestureMaster: EnvelopePoint[] | null` running beside `past` / `future` / `undoGesture`.
  - Actions: `{ type: 'SET_MASTER_ENVELOPE'; payload: EnvelopePoint[] }` (undoable, coalesce group `'master-envelope-drag'`); `{ type: 'SET_SHOW_MASTER_TRACK'; payload: boolean }`; `{ type: 'SET_MASTER_TRACK_HEIGHT'; payload: number }` (clamped 44..400); `{ type: 'LOAD_MASTER_TRACK'; payload: MasterTrackData }` (not undoable, no revision).
  - `utils/masterTrack.ts`: `export interface MasterTrackData { envelope: EnvelopePoint[]; show: boolean; height: number }`; `export const DEFAULT_MASTER_TRACK: MasterTrackData`; `export function readMasterTrack(raw: unknown): MasterTrackData` (validates; a `db` of `null` → `-Infinity`; anything malformed → the default's field); `export function masterTrackOf(state: Pick<TracksState, 'masterEnvelope' | 'showMasterTrack' | 'masterTrackHeight'>): MasterTrackData`.

- [ ] **Step 1: Write the failing tests**

Reducer (`masterTrack.reducer.test.ts`), each starting from the reducer's initial state with one audio track holding one clip:
- `SET_MASTER_ENVELOPE` sets the points, pushes one undo entry, bumps `revision` (project now unsaved); UNDO restores `[]`, REDO restores the points.
- Two `SET_MASTER_ENVELOPE` within the coalesce window make ONE undo entry.
- Review Focus 2: master edit, then a clip edit (`UPDATE_CLIP_ENVELOPE_POINTS`) → UNDO restores the clip only (master points kept); UNDO again clears the master points; REDO twice restores both in order. And the reverse order.
- `BEGIN_UNDO_GESTURE` → `SET_MASTER_ENVELOPE` → `CANCEL_UNDO_GESTURE` restores the master points; with `END_UNDO_GESTURE` it pushes one entry.
- `SET_SHOW_MASTER_TRACK` / `SET_MASTER_TRACK_HEIGHT` leave `past.length` and `revision` unchanged; height 10 → 44, 900 → 400.

Saved form (`masterTrack.test.ts`):
- Review Focus 1: `readMasterTrack(JSON.parse(JSON.stringify({ envelope: [{ time: 3, db: -Infinity }], show: true, height: 80 })))` gives `db === -Infinity`, `show: true`, `height: 80`.
- `readMasterTrack(undefined)` and `readMasterTrack({ envelope: 'x', height: 'tall' })` give `DEFAULT_MASTER_TRACK` (field by field).

- [ ] **Step 2: Run** both files — Expected: FAIL (unknown action types, missing module).
- [ ] **Step 3: Implement.** In `tracksReducer` treat an action as an undoable change when `next.tracks !== before || next.masterEnvelope !== state.masterEnvelope`; every place that pushes to / pops from `past`, `future` or `undoGesture` (UNDO, REDO, BEGIN/END/CANCEL_UNDO_GESTURE, the main push) does the same with the master stacks, and UNDO / REDO / CANCEL restore `masterEnvelope` from them. Add `SET_MASTER_ENVELOPE` to `UNDO_ACTIONS` and `UNDO_COALESCE_GROUP`.
- [ ] **Step 4: Run** both files, then the whole sandbox suite — Expected: PASS; no existing undo test changes.
- [ ] **Step 5: Commit** `feat(master-track): state, undo and saved form`.

---

### Task 3: Saved with the project

**Files:**
- Modify: every non-test file that reads or writes a project's `masterEffects` — find them with `grep -rn masterEffects apps/sandbox/src | grep -v __tests__` (expected: `lib/projectFile.ts`, `utils/projectDatabase.ts`, `hooks/useProjectAutoSave.ts`, `hooks/useProjectManagement.ts`, `hooks/useProjectLifecycle.ts`, `utils/projectFileStore.ts`, `utils/saveCloudProject.ts`, `App.tsx`).
- Test: `apps/sandbox/src/lib/__tests__/projectFile.masterTrack.test.ts` (or beside the existing projectFile test), plus one case in `__tests__/ProjectFiles.integration.test.tsx`.

**Interfaces:**
- Consumes: `MasterTrackData`, `readMasterTrack`, `masterTrackOf`, `LOAD_MASTER_TRACK` (Task 2).
- Produces: `ProjectManifest.masterTrack?: unknown`, `ProjectBundle.masterTrack?: MasterTrackData`, `StoredProject.data.masterTrack?: MasterTrackData`; every load path dispatches `LOAD_MASTER_TRACK` with `readMasterTrack(stored.masterTrack)` where it dispatches `SET_MASTER_EFFECTS`.

- [ ] **Step 1: Write the failing tests**
- `buildProjectFile` → `readProjectFile` round trip of a bundle with `masterTrack: { envelope: [{ time: 1, db: 0 }, { time: 5, db: -Infinity }], show: true, height: 200 }` returns it equal (the −∞ intact).
- An older bundle with no `masterTrack` reads back as `DEFAULT_MASTER_TRACK`.
- Integration (faked bridge, as the file's other cases): show the row, add a point via `SET_MASTER_ENVELOPE` through the UI's dispatch or the menu, save, reopen → the row is shown and the point is there.
- [ ] **Step 2: Run** — Expected: FAIL (`masterTrack` dropped).
- [ ] **Step 3: Thread `masterTrack` through every site from the grep**, writing `masterTrackOf(state)` beside `masterEffects` and loading with `readMasterTrack`. The autosave's deps include it so a master edit autosaves.
- [ ] **Step 4: Run** the new tests and the sandbox suite — Expected: PASS.
- [ ] **Step 5: Commit** `feat(master-track): saved with the project`.

---

### Task 4: The engine hears it

**Files:**
- Modify: `packages/audio/src/AudioPlaybackManager.ts`
- Modify: `apps/sandbox/src/__tests__/audioMock.ts` (new members)
- Modify: the mixdown callers (`App.tsx`, `components/AppDialogs.tsx`) and `hooks/usePlaybackControls.ts` (push the curve)
- Test: `apps/sandbox/src/hooks/__tests__/usePlaybackControls.masterAutomation.test.tsx`

**Interfaces:**
- Consumes: `masterGainAt`, `planMasterRamps`, `applyMasterAutomation`, `MasterPoint` (Task 1); `state.masterEnvelope` (Task 2).
- Produces on `AudioPlaybackManager`:
  - `setMasterAutomation(points: MasterPoint[]): void` — stores, and while playing re-plans from the current position.
  - `setMasterVolume(volume: number)` keeps its signature; it now sets the master gain node's base level (and the preview gain), not the Destination's volume.
  - `mixdown(tracks, masterAutomation?: MasterPoint[])` — applies `applyMasterAutomation` to the rendered channels before encoding; no master volume.

- [ ] **Step 1: Write the failing test** — rendering `usePlaybackControls` with the audio mock: after `SET_MASTER_ENVELOPE` the manager's `setMasterAutomation` is called with the new points, and once on mount with `[]`.
- [ ] **Step 2: Run** — Expected: FAIL (never called).
- [ ] **Step 3: Implement in the manager.**
  - A `masterGain: Tone.Gain` created once and connected `masterGain → masterMeter → destination` whenever `loadClips` rebuilds the meter; every per-track meter connects to `masterGain` (was `masterMeter`). The Destination's volume stays 0 dB.
  - `playPreview` connects through a `previewGain: Tone.Gain` at the master volume, not to the Destination directly.
  - Scheduling: a private `replanMaster()` cancels the gain param's scheduled values and, from the transport's song position `pos` (read from ticks, as the playhead is) and the speed, schedules `planMasterRamps(points, pos, end)` — `end` the loop end while looping, else the project end + a margin — at context time `Tone.now() + (ramp.time − pos) / speed`, each value × master volume; use exponential ramps between finite gains and a set-value at a 0 gain (an exponential ramp cannot reach 0). Call it on `play`, `seek`, `setVarispeed`, the transport's loop event, `setMasterVolume` and `setMasterAutomation`. When stopped, the gain sits at volume × `masterGainAt(points, position)`.
  - `mixdown(tracks, masterAutomation = [])`.
  - `cd packages/audio && pnpm build`.
- [ ] **Step 4: Push the curve from the app.** `usePlaybackControls` (where the manager is held) calls `setMasterAutomation(state.masterEnvelope)` in an effect on `state.masterEnvelope`; the two mixdown callers pass `state.masterEnvelope`. Add `setMasterAutomation` to `audioMock.ts`.
- [ ] **Step 5: Run** the test and the sandbox suite — Expected: PASS.
- [ ] **Step 6: Check by hand** in the browser (Generate › Tone on a track, a fade drawn later in Task 5 — or, before Task 5, by dispatching `SET_MASTER_ENVELOPE` from the dev console's React state): playback fades; a loop region over the fade repeats it each pass (Review Focus 5); play-at-speed 50% fades over twice the time. Record what was heard in the ledger; jsdom has no audio.
- [ ] **Step 7: Commit** `feat(audio): a master gain carries volume and automation; mixdown applies it`.

---

### Task 5: The row

**Files:**
- Create: `apps/sandbox/src/components/master/MasterTrackHeader.tsx` (+ `.css`), `MasterLane.tsx`, `MasterAutomationStrip.tsx`, `MasterRowResizeEdge.tsx`
- Modify: `packages/components/src/TrackControlSidePanel/TrackControlSidePanel.tsx` (a `footer?: React.ReactNode` prop rendered after the scrolling list, outside it), `packages/components/src/AddTrackFlyout/AddTrackFlyout.tsx` (`footer?: React.ReactNode`, after a divider, inside the menu body), both re-built
- Modify: `apps/sandbox/src/components/EditorLayout.tsx` (the canvas+rulers row becomes the top of a column whose bottom is the master row: lane under the canvas wrapper, a blank cell the vertical rulers' width under the rulers), `apps/sandbox/src/data/menuDefinitions.ts` (Tracks › Show master track), `App.tsx` (deps)
- Test: `apps/sandbox/src/components/master/__tests__/MasterRow.test.tsx`, cases in `__tests__/EditorLayout.integration.test.tsx`

**Interfaces:**
- Consumes: Task 2's state and actions; `useMasterMeter`'s `masterVolume`, `handleMasterVolumeChange`, `masterLevelLeft`, `masterLevelRight` (passed down from App through EditorLayout as `master` props); `EnvelopeInteractionLayer`, `EnvelopeOverlay` from components.
- Produces:
  - `MasterTrackHeader({ volume, onVolumeChange, levelLeft, levelRight, height, onOpenEffects, onCollapse, onExpand, onResetHeight, onHide })` — "Master" in `accent.secondary`, a volume slider on the toolbar knob's 0..1 mapping, a stereo meter, an Effects button (`onOpenEffects` opens the effects panel; its Master section is always there), a ⋯ menu: Track height ▸ (Collapse · Expand · Reset height), divider, Hide master track. `[data-master-header]`.
  - `MasterLane({ points, onPointsChange, envelopeMode, pixelsPerSecond, contentWidth, scrollLeft, height, playheadPosition })` — `EnvelopeInteractionLayer` with `x` = the canvas content offset (12), `width` = `contentWidth`, `duration` = `contentWidth / pixelsPerSecond`, `enabled` = `envelopeMode`; `EnvelopeOverlay` always drawn (idle look while the tool is off); inner content translated by `-scrollLeft`; the playhead line drawn through it; `[data-master-lane]`.
  - The row (and the strip) has a 1px `accent.secondary` line along its top edge; the lane's background is the empty-lane colour tinted toward `accent.secondary` (`color-mix`, ~8%) so it reads as not-a-track; the vertical-ruler cell is blank.
  - `MasterAutomationStrip({ onShow })` — 20px, gold top line, "Master volume automation is on", a Show button; `[data-master-automation-strip]`.
  - Row height: a top-edge drag (up = taller) on `MasterRowResizeEdge`, double-click resets to 114, dispatching `SET_MASTER_TRACK_HEIGHT`. Collapse = 44, Expand = 114 (no memory needed: a single row).
  - Doors: `AddTrackFlyout` footer = a "Show master track" checkbox (`[data-show-master-track]`); Tracks › Show master track `checked`; the header's Hide.
  - The header's controls are a Tab stop after the side panel's list; it carries no `data-track-panel-index` and no track index.

- [ ] **Step 1: Write the failing tests**

`MasterRow.test.tsx` (component level):
- `MasterLane` in envelope mode: a click on the line (y at 0 dB for a lane of `height`) at x = 12 + 5 s × pps calls `onPointsChange` with a point at `time ≈ 5`, `db ≈ 0`; with `envelopeMode={false}` a click calls nothing.
- `MasterLane` with `scrollLeft` 300 places the same point 300px further left.
- `MasterTrackHeader`: the ⋯ menu lists Track height, Hide master track; Hide calls `onHide`; the volume slider reflects `volume={0.5}` and reports a change through `onVolumeChange`.
- `MasterAutomationStrip`: Show calls `onShow`.

EditorLayout integration:
- Tracks › Show master track shows `[data-master-header]` and `[data-master-lane]`; again hides them; the Add new flyout's checkbox does the same and reflects the state.
- Hidden with points (dispatch `SET_MASTER_ENVELOPE` while hidden) → `[data-master-automation-strip]` shows; its Show button shows the row. Hidden with no points → no strip.
- Review Focus 4: with three tracks and the row shown, ⌘A selects 3 tracks; ↓ from the last track's header does not focus the master header; Delete track on the last track leaves the master row in place; `document.querySelectorAll('[data-track-panel-index]')` has 3 entries.
- Showing the row changes no track's height and leaves `past.length` and `revision` unchanged.
- [ ] **Step 2: Run** — Expected: FAIL (components missing).
- [ ] **Step 3: Implement** the four components, the two `footer` props (build components), the EditorLayout column (the lane follows the canvas scroller's `scrollLeft` from the existing scroll handler; the side panel footer and the lane share `state.masterTrackHeight`, or 20 for the strip), the Tracks menu item and App deps. The row draws only when `showMasterTrack`; the strip only when hidden and `masterEnvelope.length > 0`.
- [ ] **Step 4: Run** the new tests and both suites — Expected: PASS.
- [ ] **Step 5: Check in the browser**: the row stays at the bottom while 20 tracks scroll; its lane scrolls sideways with the canvas; the three columns line up; drawing a fade with the Envelope tool on; resizing; the strip after hiding. Screenshot for the hand-over.
- [ ] **Step 6: Commit** `feat(master-track): the pinned master row`.

---

### Task 6: One master volume in the mixer

**Files:**
- Modify: `packages/components/src/MixerChannel/MixerChannel.tsx` (`volumeMax?: number`, default `FADER_MAX`), rebuild
- Modify: `apps/sandbox/src/components/editor/MixerDockPanel.tsx`, EditorLayout (pass `master` through)
- Test: `packages/components/src/MixerChannel/__tests__/MixerChannel.volumeMax.test.tsx`; a case in `EditorLayout.integration.test.tsx`

**Interfaces:**
- Consumes: the `master` props EditorLayout received in Task 5.
- Produces: `MixerChannelProps.volumeMax?: number` (dB). Master column: `volume = volume <= 0 ? -60 : max(-60, 20·log10(volume))`, `volumeMax={0}`, `onVolumeChange(db)` → `handleMasterVolumeChange(db <= -60 ? 0 : 10^(db/20))`, meters from `masterLevelLeft/Right`.

- [ ] **Step 1: Write the failing tests** — `MixerChannel volumeMax={0}`: the fader's `max` attribute is 0. Integration: open the mixer, move the Master fader to −6 dB → the toolbar's playback meter knob reads 50% (±1) and the master header's slider moves with it.
- [ ] **Step 2: Run** — Expected: FAIL.
- [ ] **Step 3: Implement**, rebuild components.
- [ ] **Step 4: Run** both suites — Expected: PASS.
- [ ] **Step 5: Commit** `feat(mixer): the Master column is the master volume`.

---

### Task 7: The rule and the map

**Files:** `CLAUDE.md` (a "THE MASTER ROW" product rule after the Plot spectrum rule: placement, doors, hidden strip, the lane's editing, absolute time, undo / unsaved rules, the engine's master gain and the meter moving after it, mixdown, the preview, the mixer cap, what is NOT built), `docs/codebase-map.md` (the four components, `utils/masterTrack.ts`, `masterAutomation.ts`, the reducer).

- [ ] **Step 1:** Write both. **Step 2:** Run all gates. **Step 3: Commit** `docs: the master row rule and map entries`.
