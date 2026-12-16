# Codebase Map

"Start here" navigation index — answers "where does X live?" for a context-free agent.
For background on any section, follow the deep-dive doc links at the bottom.

---

## Packages (`packages/`)

| Published name | Directory | What it owns |
|---|---|---|
| `@audacity-ui/core` | `packages/core/` | Shared TypeScript interfaces and accessibility utilities (tab groups, roving tabindex, a11y profiles) |
| `@audacity-ui/tokens` | `packages/tokens/` | Design tokens — theme definitions, color palettes, typography values |
| `@audacity-ui/components` | `packages/components/` | 100+ UI components: ClipDisplay, TrackNew, EnvelopeInteractionLayer, EffectsPanel, rulers, overlays, etc. |
| `@audacity-ui/audio` | `packages/audio/` | Tone.js-backed audio playback; entry point is `packages/audio/src/AudioPlaybackManager.ts` |

---

## Apps (`apps/`)

| App | Directory | What it owns |
|---|---|---|
| `@audacity-ui/sandbox` | `apps/sandbox/` | Vite + React 19 full UI — the primary development and testing target; dev server on port 5173; run tests with `pnpm --filter @audacity-ui/sandbox test` |
| Desktop | `apps/desktop/` | Electron wrapper around the built sandbox; main process entry is `apps/desktop/src/main.cjs` |
| `@audacity-ui/docs` | `apps/docs/` | Storybook component documentation site |
| `@audacity-ui/static-smoke` | `apps/static-smoke/` | Standalone-render regression page for smoke-testing component output without the full app |

---

## Where State Lives (`apps/sandbox/src/contexts/`)

| File | What it owns |
|---|---|
| `TracksContext.tsx` | Hub for all track/clip state. Holds the state shape, the `TracksProvider`, and the outer `tracksReducer` (which owns UNDO/REDO + undo-history coalescing). Domain mutation logic is **not** here — it lives in `contexts/reducers/` (see below). Most audio-editing state flows through here |
| `DialogContext.tsx` | Dialog open/close state (wraps `useDialogState` hook); replaces prop drilling of ~15 dialog states |
| `ContextMenuContext.tsx` | Context-menu visibility and positioning (wraps `useContextMenuState` hook); manages 8 menu types |
| `SpectralSelectionContext.tsx` | Spectral selection read/write — 6 properties |
| `AudioEngineContext.tsx` | Audio engine service (refs + methods, no React state) |
| `PlaybackContext.tsx` | Value-provider for playback (`usePlayback()`): App calls `usePlaybackControls` and provides its return — consumers read `audioManagerRef`/`isPlaying`/etc. from context instead of drilled props |
| `LoopRegionContext.tsx` | Value-provider for loop-region drag/resize (`useLoopRegionContext()`): App calls `useLoopRegion` (needs App-local `timeSelection`/`bpm`/`beatsPerMeasure`) and provides its return, same pattern as `PlaybackContext` |

User preferences state is the exception — it lives in the components package, not here: `packages/components/src/contexts/PreferencesContext.tsx` (consumed app-wide via `usePreferences`). It's now split into domain-slice hooks over the same provider — `useGeneralPrefs()`, `useAppearancePrefs()`, `useEditingBehaviorPrefs()` — so consumers that only need one slice don't re-render on unrelated preference changes; `usePreferences()` still returns the full value for existing callers.

### Tracks reducer — domain split (`apps/sandbox/src/contexts/reducers/`)

`tracksReducer` is two layers: the **outer** wrapper in `TracksContext.tsx` (undo/redo + coalescing) delegates all domain logic to `innerReducer`, which is pure routing — it maps each action to one domain via `domains.ts` and calls that domain's sub-reducer. To change how an action behaves, edit its domain reducer; to add an action, add it to the `TracksAction` union, map it in `domains.ts` (the `Record<TracksAction['type'], Domain>` type fails the build if you forget), and handle it in the domain reducer.

| File | Domain / responsibility |
|---|---|
| `domains.ts` | `ACTION_DOMAIN` — the action→domain routing table (compiler-enforced exhaustive) |
| `tracksDomainReducer.ts` | Track add/update/delete/move/height/view/ruler/spectrogram |
| `clipsReducer.ts` | Clip add/update/delete/move/trim/stretch/placement, group/ungroup, labels, time-range cut |
| `selectionReducer.ts` | Clip/track/label selection, focus, hovered point |
| `envelopeReducer.ts` | Envelope points + envelope mode toggles |
| `effectsReducer.ts` | Track + master effects chains |
| `midiReducer.ts` | Piano-roll + MIDI note/clip actions |
| `viewReducer.ts` | View modes, playhead, time selection, cut mode, snap |
| `recordingReducer.ts` | Recording start/stop/meters |
| `masterTrackReducer.ts` | The master row: its volume automation (`SET_MASTER_ENVELOPE`, undoable — its stacks `pastMaster` / `futureMaster` / `undoGestureMaster` run one-for-one beside the tracks' in the outer wrapper), shown / height (`SET_SHOW_MASTER_TRACK`, `SET_MASTER_TRACK_HEIGHT`, the view) and `LOAD_MASTER_TRACK` |
| `automationReducer.ts` | Automation: a track's curves (`SET_AUTOMATION_POINTS`, one per parameter) and its lanes, views of them, as many as wanted, empty until their header picks a parameter (`ADD_AUTOMATION_LANE`, `SET_AUTOMATION_LANE_PARAM`, `REMOVE_AUTOMATION_LANE` — undoable; `SET_AUTOMATION_LANE_HIDDEN` / `_HEIGHT` by lane id, `MOVE_AUTOMATION_LANE` (a lane's place in its track's stack — an edit, undoable) and `SET_AUTOMATION_LANES_COLLAPSED` — the track's lanes folded away by its header's chevron, `Track.automationLanesCollapsed` — the view, kept through undo by `keepLaneView` / `keepTrackView`); refused on label / folder / MIDI tracks |

Behavior is locked by `__tests__/tracksReducer.characterization.test.ts` and `__tests__/reducerRouting.test.ts`.

---

## Where Interactions Live

### Drag / gesture hooks (`apps/sandbox/src/hooks/`)

| File | What it owns |
|---|---|
| `useClipDragging.ts` | Clip drag with multi-select support |
| `utils/cloneClipsInPlace.ts` | Copies of clips over their sources — the first move of an Option+drag (`useClipDragging`, `duplicateOnFirstMove`) |
| `useClipTrimming.ts` | Clip left/right edge trimming — driven by the trim handles on a selected clip, and by the edge hit zones `TrackNew` draws on an unselected one (`packages/components/src/utils/clipEdgeHitZones.ts`). Which clips a drag moves: `utils/trimParticipants.ts` |
| `useClipStretching.ts` | Clip time-stretching |
| `useMarqueeSelection.ts` | Rubber-band marquee selection — right-drag or Cmd/Ctrl+left-drag (`isMarqueeTrigger`) |
| `useZoomControls.ts` | Zoom in/out, fit-to-window |
| `useGrabToPan.ts` | Middle-click / grab-to-pan scrolling |
| `useLoopRegion.ts` | Loop region drag and resize |
| `useLabelDragging.ts` | Label drag interactions |
| `useSplitTool.ts` | Split-mode click-to-split tool — state, Shift-sync + hover effects, and the split mouse-handler branches (extracted from Canvas; wired back into Canvas's guard chain in order) |
| `useCanvasPointerHandlers.ts` | Canvas's nine mouse handlers (mousedown/move/up/contextmenu across clips, labels, marquee, split) — extracted verbatim from Canvas |
| `useDragHighlightIds.ts` | Derives `draggingClipIds` (mouse-drag ghosting) / `raisedClipIds` (Cmd+Arrow z-index lift) that Canvas uses to highlight clips mid-drag |
| `useTrackKeyboardHandlers.ts` | Track-level vertical navigation + selection keyboard handling |
| `useCmdArrowMove.ts` | Cmd/Ctrl-release overlap resolution for Cmd+Arrow clip moves — listens for keyup, reconciles final clip positions against neighbors |
| `useToolbarLayout.ts` | The toolbar layout per workspace (preferences `toolbarLayouts`; seeds from `defaultToolbarLayout`) — custom toolbars, 2026-11-09 |
| `useToolbarBarDrag.ts` | A bar's grip drag between the four docks: ghost and drop target; the landing is `utils/toolbarDockDrop.ts` `resolveBarDrop` (in a row beside a bar, or a NEW ROW — `locateDockSpot`, shared with the tool drag; rows 2026-11-10) |
| `useToolbarToolDrag.ts` | A tool's drag in the toolbars' edit mode (2026-11-10); the landing is `utils/toolbarToolDrop.ts` `resolveToolDrop` — join a bar, a new bar beside one, or a new bar on a new row |
| `useKeyboardShortcuts.ts` | **Keyboard routing hub** — delegates to domain handlers below |

**EditorLayout effect hooks** (extracted from EditorLayout; each a self-contained `useEffect`):
| File | What it owns |
|---|---|
| `usePianoRollSmoothScroll.ts` | RAF ease-out scroll to the selected MIDI clip; returns `skipPianoRollScrollRef` |
| `useAutoOpenPianoRoll.ts` | Opens the piano roll when a MIDI track gains focus |
| `useDrawerTabAutoSwitch.ts` | Switches the bottom-drawer tab when mixer/piano-roll open/close |
| `useTimeSelectionTabHandler.ts` | Global keydown: Tab behavior during a time selection |
| `useFlatNavTabRouter.ts` | Global keydown: flat-nav Tab interception + DOM-ordered focus routing |

**EditorLayout interaction hooks** (deps-object convention — take an explicit deps object, return handlers/state; extracted from EditorLayout):
| File | What it owns |
|---|---|
| `useMeasuredWidth.ts` | `ResizeObserver`-backed `clientWidth` of a ref'd element (`useLayoutEffect`, so the value is settled before first paint); feeds `TimelineRuler`'s `viewportWidth` |
| `useRulerFlyout.ts` | Vertical-ruler flyout state + hit-testing — right-click-anywhere context menu (`handleRulerContextMenu`) and per-track keyboard/click activation (`openRulerFlyoutForTrack`); owns `rulerTriggerRef` (read by `<RulerFlyout>` for focus restoration on close) |
| `useTimelineRulerInteractions.ts` | Handler bundle for the timeline-ruler wrapper: Escape/Shift+F10 context menu, Arrow-key playhead nudge (with snap math), mouse-cursor time tracking, async click-to-play, right-click context menu |
| `useTrackPanelHandlers.ts` | Per-track control-panel handlers factored out of EditorLayout's `state.tracks.map(...)` render loop — mute/solo (plain + Cmd/Ctrl-exclusive), focus/reorder/vertical-nav, add-label, menu, click/range-selection, Tab/Shift+Tab routing. Exports `toggleScopeOrTrackSelection`, the single copy shared by the track panel's `onToggleSelection` and Canvas's `onContainerEnter` Cmd/Ctrl+Enter branch |

**App effect/state hooks** (extracted from App.tsx): `useFocusDebugger`, `useMixerPanelListener`, `usePlotSpectrumListener` (the Plot spectrum window's open state; a macro step opens it by window event), `useTimeCodeFormats`, `useLocalStorageBackedState<T>`, `useInitialTrackSelection`, `useProjectAutoSave`, `useCloudProjectCleanup` — each a self-contained state/effect cluster. Big handler flows (side-effectful — DOM/network/toasts/IndexedDB; take explicit deps objects) live in `utils/`: `generateTone.ts`, `importAudio.ts`, `saveCloudProject.ts`.

**App.tsx orchestration hooks** (later extraction pass — the cloud-load flow, menu wiring, and scroll/zoom sync that used to be inline in App.tsx):
| File | What it owns |
|---|---|
| `useProjectLifecycle.ts` | New/open/close/delete project flow, including cloud-project loading and the missing-plugins scan on open |
| `useMenuDefinitions.ts` | Builds the in-app menu definition tree (File/Edit/View/etc.) from current app state and callbacks |
| `useElectronMenuBridge.ts` | Routes native Electron menu clicks to the same handlers the in-app menu uses, by label lookup; desktop-only |
| `useCanvasScrollSync.ts` | Wheel-zoom and two-pane (canvas + track-header) scroll sync |
| `useMasterMeter.ts` | Master output meter + master volume, reading the audio engine's dedicated master `Tone.Meter` |
| `utils/recordingMeterStore.ts` | The MICROPHONE's meter (level, peak since the last recording start/stop, recent peak) as an external store — `recordingMeters.set/get/reset/subscribe`, `useRecordingMeters(live)`, `useRecordingClipped()`. Fed by `useRecording`'s managers, read by `components/editor/MeteredTrackControlPanel.tsx` (the track header wrapper EditorLayout renders). NOT in the tracks state: 60 readings a second there re-rendered the whole app |
| `utils/projectDatabase.ts` | The stored projects (IndexedDB via Dexie, `AudacityProjects`). `getProjects()` is the LIST — a `ProjectListEntry` per project (names, dates, thumbnail, `trackCount`), never the project's data (2026-12-09: it returned every project whole, ~64 MB held); `getProject(id)` reads one whole. Test: `utils/__tests__/projectDatabase.list.test.ts` |
| `utils/projectFileStore.ts` | PROJECTS ARE FILES IN THE DESKTOP APP (2026-12-09): the page's side of the shell's project file bridge (`apps/desktop/src/projectFiles.cjs`) — `projectFilesApi()` (null in the browser), `writeProjectFile`, `loadLocalProject` (a project with a file opens from it; an unsaved draft keeps its tracks), `untitledName`, `displayPath`. The flows: `useProjectManagement.saveProjectToFile`, App's `openProjectFromDisk` / `requestCloseProject`, `hooks/useUnsavedProjects.ts`, `components/SaveChangesDialog.tsx`; unsaved = `hasUnsavedChanges` in TracksContext (revisions beside the undo stack). `utils/settleWithin.ts`: a save never waits on the thumbnail |
| `utils/audioRecovery.ts` | THE RECOVERY FOLDER (2026-12-09, the desktop app): which clips' audio is in no project file and has still to be written to the shell's recovery folder (`apps/desktop/src/projectRecovery.cjs`) — `audioClipIds`, `markClipAudioSafe`, `clipsNeedingRecovery`, `recoverNewClipAudio`. Written by `hooks/useAudioRecovery.ts` 800 ms after the tracks change; read back by `projectFileStore.loadLocalProject`; emptied by a save to file, Don't save, and removing the project |
| `utils/groupClickSelection.ts` | What a plain click on a clip does to the selection (2026-12-09): `plainClipClick` — the group on the first click, that clip ALONE on a click inside a group already selected whole — and `groupMateIds`, the unselected rest of a part-selected group (outlined: TrackNew `groupMateClipIds` → `data-group-mate`, Clip.css). Read by `CanvasTrackList.onClipClick`, whose 'alone' click ENTERS the group (`SELECT_CLIPS` `enterGroup` → `TracksState.enteredGroupId`); inside it `utils/groupMoves.ts` (`isInsideGroup`, `withGroupMembers`, `movingTrackSpan`, the reducer's `moveWithGroups`) moves the clip alone |
| `hooks/useMissingProjectFiles.ts` | Which recent projects' files have gone (2026-12-09, the desktop app): asked of the shell when the list changes and on window focus; Home marks them (`StoredProject.missing`, `ProjectThumbnail.isMissing`). Opening one: `components/MissingProjectDialog.tsx` — Locate… / Remove from list / Cancel, answered by App's `answerMissingProject` |
| `useAudioDeviceMenu.ts` | "Audio setup" menu anchor + selected recording/playback device + available `MediaDeviceInfo` lists |
| `usePlugins.ts` | Plugin list state, syncing installed/disabled effects, missing-plugin detection on project load |

Pure geometry helpers used by Canvas + the split tool live in `apps/sandbox/src/utils/canvasGeometry.ts` (`resolveTrackIndexFromY`, `buildSplitForTrack`). Other extracted `utils/`: `canvasLayout.ts` (Canvas layout math), `snapGuideline.ts` (snap-guideline time calculation for trim/stretch), `clipKeyboardEdit.ts` (keyboard trim/stretch batch + announcement text, used by `CanvasTrackList`), `envelopePointSizes.ts` (projects an `EnvelopePointStyle` profile down to the size fields Canvas needs), `findMissingEffects.ts` (scans a project for effects the user doesn't have installed), `cloudProjects.ts` (loads a cloud project into the `StoredProject` shape). `packages/components/src/ClipBody/waveformGeometry.ts` holds the equivalent pure waveform-pixel-geometry helpers for `ClipBody`.

**Clip overlap / crossfades (2026-09-21)** — clips may overlap; array position is the z-order (moves raise). Crossfade geometry (edge-overlap regions + equal-power curves, drawn as the X by `TrackNew`) is `packages/components/src/utils/clipCrossfades.ts`; the audible mirror (gain segments baked into playback/mixdown buffers, incl. containment occlusion-mute) is `packages/audio/src/crossfadeGain.ts`. The two MUST stay in agreement — see the product rule in CLAUDE.md. Per-clip FADES (user-set `fadeIn`/`fadeOut` seconds on `Clip`, `SET_CLIP_FADE` action) share the same primitive: handles + curves render in `TrackNew` (`renderClipFades`), gains bake through the same `crossfadeGain` segments. Default shapes differ by kind (2026-09-29): a quick fade is an S-curve, a crossfade equal-power — `DEFAULT_QUICK_FADE_SHAPE` / `DEFAULT_CROSSFADE_SHAPE`, defined in both files and held together by `apps/sandbox/src/__tests__/crossfadeGain.test.ts`. A quick fade's shape is a handle the S-curve passes through (`FadeHandle`, `handleCurveGain`, `FADE_HANDLE_LIMITS`), likewise mirrored in both files; its controls show on the selected clip and on the clip under the pointer. The old `resolveOverlap.ts` eviction machinery is deleted.

EditorLayout's focus routing and track-management math are extracted the same way: `focusRouting.ts` — pure DOM-query helpers (`findTrackControlPanelByIndex`, `findFirstButtonInTrackControlPanel`, `findLastButtonInTrackControlPanel`, `resolveTrackDropIndex`, `findFirstClipInTrack`, `findLastClipInTrack`, `findTrackRulerByIndex`, `findTrackContainerByIndex`, `findSelectionToolbarFirstGroup`) that only locate elements — they never call `.focus()` or dispatch, leaving that to the caller. `trackManagement.ts` — pure id/name allocation + duplication math for `onAddTrackType`/`onDuplicateTrack` (`nextTrackId`, `nextClipId`, `buildNewTrack`, `buildDuplicatedTracks`; the latter applies the clip-group copy invariant across the union of every track duplicated in one operation).

### Keyboard handlers (`apps/sandbox/src/hooks/handlers/`)

| File | What it owns |
|---|---|
| `clipboardHandlers.ts` | Cut / copy / paste |
| `deleteHandlers.ts` | Delete / clear selection — the selected automation lane first (2026-12-16: Remove lane, its points with it), then labels, the range, clips |
| `navigationHandlers.ts` | Arrow keys, Home/End, J/K clip-edge nav |
| `playheadSelectionHandlers.ts` | Playhead move, selection extend |
| `transportHandlers.ts` | Space/play/stop/record transport keys |
| `trackCreationHandlers.ts` | Cmd+T / Shift+T / Shift+L — new mono/stereo/label track |
| `groupHandlers.ts` | Cmd+G / Cmd+Shift+G — group / ungroup the selected clips (menu items share them); `utils/groupMoves.ts` = a move takes the whole group |
| `splitHandlers.ts` | Cmd+I / Cmd+Shift+I — split clip(s) at the playhead, or at both edges of a time selection (`utils/splitClip.ts`) |
| `duplicateHandlers.ts` | Cmd/Ctrl+D — duplicate focused clip(s)/track(s) |
| `effectsPanelHandlers.ts` | E — toggle effects panel with focus capture/restore |

`useKeyboardShortcuts.ts` remains the dispatcher: one ordered `keydown` guard chain that delegates to these modules. Escape, Cmd+Arrow clip-move, and ArrowUp/Down are still inline (order-coupled focus logic, deferred).

---

## Where Rendering Happens

| File | What it owns |
|---|---|
| `packages/components/src/Track/TrackNew.tsx` | Component-based track renderer — lays out clips, positions EnvelopeInteractionLayer overlays |
| `packages/components/src/ClipBody/ClipBody.tsx` | Canvas-based clip body — waveform, spectrogram, and envelope fill drawing. Pure pixel-geometry math split into `packages/components/src/ClipBody/waveformGeometry.ts` |
| `apps/sandbox/src/components/GridOverlay.tsx` | Beat/measure grid SVG overlay (extracted from Canvas); exports pure `computeGrid` |
| `apps/sandbox/src/components/Canvas.tsx` | Main rendering coordinator — manages track layout, time/spectral selection, coordinates `CanvasTrackList` and overlay rendering (see also: known debt below) |
| `apps/sandbox/src/components/canvas/CanvasTrackList.tsx` | Owns the per-track render loop — maps `tracks` to `TrackNew` + `LabelRenderer`, wiring clip/label/envelope props and ~10 tracks-reducer dispatch types directly (deliberate: mirrors how Canvas.tsx did it pre-refactor, not a new coupling). Extracted verbatim from Canvas.tsx; see also: known debt below |
| `apps/sandbox/src/components/LabelRenderer.tsx` | Label-system coordinator (rewritten 2026-09, `labels-rewrite`): maps a track's labels to `LabelItem`s with metrics from `useAppearancePrefs().labelTextSizePt`, owns inline-editing state (`editingLabelId`, auto-edits newly added empty labels), computes adjacency (`leftNeighborOf`/`rightNeighborOf`, `EDGE_EPS` 1e-6 within a packing row) for shared junction stalks, and builds `snapTargets` (other labels' edges) for 8px magnetic edge snapping |
| `apps/sandbox/src/components/labels/LabelItem.tsx` | One label — banner, ears, stalks, inline editor. The interaction rulebook lives here: ears ALWAYS stretch (anchor = opposite edge, min/max swap like AU3 `SelectedRegion::ensureOrdering`), 6px zero-width collapse detent, banner drag moves (3px threshold) and is the ONLY gesture that selects, double-click opens the editor + parks the playhead at label start (and cancels the 250ms-deferred expand-to-all-tracks toggle on an already-selected region label), adjacent labels share ONE junction stalk (owned by the right label, always a both-mover) unless one is selected (it reasserts both ears; its boundary ear then stretches only itself — the unlink gesture), stalk hover lights BOTH ears. State colors via `labelPalette` — `color-mix(in srgb, clipColor N%, white)` ladders over `BUILD_LABEL_COLORS` |
| `apps/sandbox/src/components/labels/labelColors.ts` | `BUILD_LABEL_COLORS` — the real build's `clip_color_1..9` palette lifted from au4 `light.cfg`/`dark.cfg` (Blue `#66A3FF` … Cyan `#48BECF`; Turquoise→`teal`). An end-to-end test (`EditorLayout.integration.test.tsx`) asserts a rendered ear is `#66A3FF` |
| `apps/sandbox/src/components/labels/labelDragTracker.ts` | Module-scoped singleton (same pattern as `pendingClipMoveResolution`): `markLabelDragEnd()`/`labelDragJustEnded()` (75ms window) let `useContainerClick` swallow the click that ends a label drag so label gestures never move the playhead |
| `apps/sandbox/src/utils/labelLayout.ts` | THE label metrics engine: `getLabelMetrics(fontSizePx)` derives banner/rowGap/padX/pointFlagGap etc. from the text size per the hand-tuned "Scaling" spec (strap = `max(20, round(1.5×text))`; ears constant 10×20; stalk 1px with 9px hit zone; radius 2px; 4px-grid rhythm). `labelPtToPx` converts at CSS 96dpi (9pt = classic 12px — AU3's font dialog is POINTS). Row packing (`calculateLabelRows`), hit testing and point-label width all take a metrics param (`CLASSIC_METRICS` default) |
| `apps/sandbox/src/components/canvas/MarqueeRect.tsx` | Marquee-selection rectangle overlay (right-drag or Cmd+left-drag) |
| `apps/sandbox/src/components/canvas/SnapGuideline.tsx` | 1px vertical guideline shown at the snap target during trim/stretch |
| `apps/sandbox/src/components/canvas/SplitPreviewLine.tsx` | Split-tool hover preview line (single track, or all tracks with Shift held) |
| `apps/sandbox/src/components/editor/LoopRegionStalks.tsx` | Two vertical stalks marking loop-region start/end; used in both the timeline ruler row and the canvas row of `EditorLayout.tsx` (differ only in `height`) |
| `apps/sandbox/src/components/editor/PunchPointIndicator.tsx` | 1px vertical line marking the punch-in (roll-in recording) point; same ruler/canvas dedup as `LoopRegionStalks` |
| `apps/sandbox/src/components/editor/EditorBottomDrawer.tsx` | Unified tabbed drawer (Mixer + Piano Roll + Macros when docked bottom) docked to the bottom of the editor — extracted verbatim from `EditorLayout.tsx`. Owns tab defs/order/close (mixer close fires the `close-mixer-panel` window `CustomEvent`; piano-roll close dispatches `SET_PIANO_ROLL_OPEN`), the `PanelHeader` resize drag (self-cleaning `document` `mousemove`/`mouseup` listeners attached on `mousedown`), mixer channel building (one `MixerPanelChannel` per non-label track, passed as `channels`; Master is a separate `masterChannel` prop that `MixerPanel` renders last, after `channels`), and ~15 piano-roll MIDI handlers (`onAddNote` writes `skipPianoRollScrollRef`, owned by `usePianoRollSmoothScroll`; `onMoveNotes` is an intentional no-op). `state` arrives as a single prop — the same `TracksState` object `EditorLayout` reads, not re-derived; `dispatch` comes from `useTracksDispatch()` inside the component |
| `apps/sandbox/src/components/editor/TrackEffectsPanel.tsx` | Sidebar effects panel (track effects chain + master effects chain below) — verbatim extraction of `EditorLayout`'s former inline "Effects Panel" block. Renders `<EffectsPanel mode="embedded">` inside the left `DockPanel` (which owns the tab bar, close button and dock chrome); `markMissing`/`buildEffectIdSets` (also exported from here) annotate effect names with "(missing)"/"(sign in to use)" when the underlying plugin isn't installed/signed-in — a render-only, non-mutating annotation. `dispatch` comes from `useTracksDispatch()` inside the component; `effectsPanel`/picker/dialog/marketplace state stays lifted in `EditorLayout` and is passed down as setters |
| `apps/sandbox/src/components/editor/MacrosDockPanel.tsx` | Sandbox wiring for the dockable `MacrosPanel` — reads `useMacros()`, owns import (file picker → JSON parse with a type guard) / export (JSON blob download) plumbing. Run-on-project executes steps through `macros/macroActions.ts` and toasts an applied/simulated summary; run-on-files stays fully toast-simulated (no batch file engine) |
| `apps/sandbox/src/components/editor/ClipPropertiesDockPanel.tsx` | Sandbox wiring for the dockable `ClipPropertiesPanel` (2026-10-02, built like Macros): resolves the clip to show (`utils/clipPropertiesTarget.ts` — the clip it was opened on, else the single selected clip, else the empty state) and maps each edit to the existing reducer action (rename/colour → `UPDATE_CLIP`, start → `MOVE_CLIP`, length → `TRIM_CLIP` clamped to the source, fades → `SET_CLIP_FADE` / `SET_CLIP_FADE_SHAPE` with the fade menu's presets, speed → `STRETCH_CLIP`). Opened from the clip context menu's "Clip properties…" (`ClipContextMenu.onOpenProperties` → `useClipProperties().openClipProperties`) |
| `apps/sandbox/src/components/SpectrumAnalyzerWindow.tsx` (+ `.css`) | The real-time spectrum analyzer (2026-12-03): Plot spectrum's graph (`PlotSpectrumWindow.tsx` / `.css`, whose classes it wears) drawn live from a tap on the mix — the master output or one track. Opened from Analyze › Spectrum analyzer... or as the `spectrum-analyzer` effect in a slot (`isSpectrumAnalyzerEffect`; App intercepts the effect dialog's opening). The tap is `AudioPlaybackManager.openSpectrumTap` (packages/audio); the per-frame maths is `createLiveSpectrum` / `spectrumColumns` / `columnDb` in `utils/spectrum.ts`, beside Plot spectrum's `computeSpectrum`. The curve is drawn imperatively in a rAF loop, not through React state |
| `apps/desktop/src/menuTarget.cjs` | Which window a native menu command is sent to: the main window of whichever window is in front (a popout is a child window with no menu bridge). Used by main.cjs's `send`; tested from the sandbox (`src/__tests__/desktopMenuTarget.test.ts`) |
| `apps/sandbox/src/components/master/` | THE MASTER ROW (2026-12-15): `MasterRowSlots.tsx` (`MasterHeaderSlot` — the side panel's `footer`; `MasterLaneSlot` — under the canvas row in `EditorLayout`), `MasterTrackHeader.tsx`, `MasterLane.tsx` (the lanes' `AutomationLaneLine`, always editable, project seconds), `MasterAutomationStrip.tsx` (hidden with automation), `MasterRowResizeEdge.tsx`. Saved form and clamps: `utils/masterTrack.ts` (`readMasterTrack`, `masterTrackOf`) |
| `apps/sandbox/src/components/automation/` | AUTOMATION LANES (2026-12-15): `AutomationLaneLine.tsx` (the line, always editable — the master's lane uses it too), `AutomationLaneCanvas.tsx` (`AutomationLanesCanvas`, a track's visible lanes under its row in `CanvasTrackList`), `LaneClipGhosts.tsx` (the track's clips drawn again, faint, behind each lane's line — the design system's `ClipBody`; the Appearance preference `showLaneGhostClips`), `AutomationLaneHeader.tsx` (what is IN a lane's row of the EXTENDED TRACK HEADER: its parameter in the design system's `Dropdown`, "Choose parameter" on an empty lane, and a ⋯ of Remove / Clear envelope points / Move lane up · down / Line color ▸ (no Hide lane since 2026-12-16) (`AutomationLane.color`, `SET_AUTOMATION_LANE_COLOR`) — the card itself, and a click on the row selecting the track, its seams, colour edge, tone and focus frame are `TrackControlSidePanel`'s, `trackLanes[i].rows`; the 1px seam all three columns share is core's `AUTOMATION_LANE_SEAM`). Model and load: `utils/automationLanes.ts` — also EFFECT PARAMETERS as lane targets (`fx:<instance id>:<parameter id>`): `automationParamOptions(track)` (the Dropdown's list: each effect a PARENT option with its parameters as children — the design system's `DropdownOption.children`), `laneParamInfo(track, param)` (name, scale, ruler kind), `withEffectInstanceIds`, `playableEffectAutomation` (what the engine plays: the Reverb's Wet/Dry, wired in `contexts/AudioEngineContext.tsx`); the parameters themselves are core's `effects/effectRegistry.ts` (`EffectDefinition.parameters`); the linear scale is components' `linearEnvelopeScale`; row height: core's `laneStackHeight` (0 for a track whose lanes are folded away). FOLD AND RESIZE are components': the lanes' HEADING ROW ("Automation · 2 lanes", since 2026-12-16, kept — folds the lanes, a + adds one) is `TrackControlSidePanel.trackLanes[i].heading`, its height core's `AUTOMATION_LANES_HEADING_HEIGHT` inside `laneStackHeight`, its blank strips `AutomationLanesCanvas.headingHeight` and `TrackRulerConfig.lanesHeading`; the header's old chevron, `TrackControlPanel.automationLanes`, is no longer passed (kept for a revert), the track menu's Hide / Show automation lanes and each lane row's bottom resize edge are `TrackControlSidePanel` (`automation.lanes` / `onLanesShown`, `onLaneResize` / `onLaneResizeReset`), and so is the REORDER drag of a lane's row (`onLaneMove` / `onLaneMoveStart` / `onLaneMoveEnd`; the lane menu's Move lane up / down is `AutomationLaneHeader.move`), wired in `EditorLayout`. A SELECTED LANE (2026-12-16, kept): `TracksState.selectedLane` + `SELECT_AUTOMATION_LANE` / `DESELECT_AUTOMATION_LANE` in `contexts/TracksContext.tsx` (`tracksReducer`'s outer wrapper, `LETS_LANE_GO`), read through `selectedLaneOf` in `utils/automationLanes.ts`; the clicks are `TrackControlSidePanel.onLaneSelect` (header row) and `AutomationLaneCanvas.tsx` (off the line); Escape in `useKeyboardShortcuts`; Delete on it is `hooks/handlers/deleteHandlers.ts` (`REMOVE_AUTOMATION_LANE`, the next lane then selected). CLEAR ENVELOPE POINTS: `useClearPointsMenu.tsx` (the right-click menu in a lane, tracks' and the master's; `clearAutomationPoints` / `clearMasterEnvelope` make the clear one undo step; the label) and `AutomationLaneHeader.onClearPoints` (the ⋯ menu's item); the master's are `master/MasterTrackHeader.tsx` and `master/MasterLane.tsx`; only the left button edits an envelope (`EnvelopeInteractionLayer`). AUTOMATE / ENTER VALUE… / RESET on an effect's knobs: `packages/components/src/EffectDialog/effects/ReverbEffect.tsx` (`onAutomate`, `hasLane`, `VALUE_ENTRY`), wired in `AppDialogs.tsx` |
| `packages/audio/src/masterAutomation.ts` | The master volume automation's curve (2026-12-15): `masterGainAt`, `planMasterRamps` (the master gain's schedule in `AudioPlaybackManager.replanMaster`), `applyMasterAutomation` (mixdown). Tested from the sandbox (`__tests__/masterAutomation.test.ts`) |
| `packages/audio/src/regionMix.ts` | Plot spectrum's reading of a range (2026-12-08): `mixRegion` mixes clip parts to mono (channels averaged, parts summed, the rates listed), `clipRenderWindow` says what of a stretched or pitched clip to render first; `AudioPlaybackManager.readRegion` / `readRegionAsHeard` build on them. Tested from the sandbox (`__tests__/regionMix.test.ts`) |
| `packages/audio/src/endedSourceDisposal.ts` | Finished Tone sources are disposed on a 10 ms timer, not in an idle callback that never comes while audio plays (2026-12-09, the desktop out-of-memory crash): `disposeEndedSourcesPromptly()`, installed once by `AudioPlaybackManager`'s constructor. Test: `apps/sandbox/src/__tests__/endedSourceDisposal.test.ts` (Tone's real `_onended`, idle starved) |
| `apps/sandbox/src/utils/spectrumFile.ts` | Plot spectrum's file (2026-12-08): `spectrumExportText` writes one curve in Audacity 3.7.9's text format under a '#' settings header; `parseSpectrumFile` reads that, or a plain Audacity 3 file, back into a `Spectrum` and the settings it names — the window's Export and Import… |
| `apps/sandbox/src/hooks/useSpectrumZoom.ts` | Scroll or pinch over a spectrum graph zooms its FREQUENCY axis about the pointer, with Option (or over the dB scale) its dB axis; a sideways scroll pans, a DRAG moves both axes with the pointer (left or middle button, measured from the press), a double-click resets both; `zoomFrequency` / `closest` serve the magnifier buttons, which zoom both axes (2026-12-03) — used by both `SpectrumAnalyzerWindow` and `PlotSpectrumWindow`. Pure maths in `utils/spectrum.ts`: `zoomFrequencyView` / `panFrequencyView` / `frequencyToAxis` / `axisToFrequency`, `zoomDbView` / `rangeDbView` / `panDbView` / `dbAxisTicks`, `frequencyViewShare`; `frequencyTicks` marks any stretch of the axis |
| `apps/sandbox/src/components/SpectrumScrollbar.tsx` | The scrollbars laid over a ZOOMED spectrum graph's foot (frequencies) and right edge (levels), in both `SpectrumAnalyzerWindow` and `PlotSpectrumWindow` (2026-12-03): value-driven (start / share of the axis, `onScroll`), thumb drag from the press, track press jumps; styles in `PlotSpectrumWindow.css` |
| `apps/sandbox/src/components/editor/dockPanels.ts` | `DockPanelId` (`'effects' \| 'macros' \| 'clip-properties'`), `PanelSide`, labels and `docksBottom` — the ONE id every placement site in `EditorLayout` keys off (dock tabs, tear-off, drag-to-dock, the tab kebab menu, the popout, the drawer), so a fourth panel is a new id and a content branch |
| `apps/sandbox/src/macros/macroActions.ts` | Macro action registry + runner (the sandbox's command engine). Qt-style: each implemented command is a `MacroAction` keyed by the command name in macro steps; `runMacroSteps` executes a macro in order against the tracks reducer, counts unregistered commands as simulated, and threads the selection view between steps so `RelativeTo="Selectionend"` composes with an earlier `Select Time` in the same run. Starter set: Select Time / Select Tracks (Set/Add/Remove) / Select (combined) / Select All / Select None, plus Plot spectrum (alias `PlotSpectrum`, fires `OPEN_PLOT_SPECTRUM_EVENT`), with `Select all`/`Clear selection` aliases matching the AU4 action titles in `data/commands.ts` (rebuilt 2026-09-10 from the real audacity/audacity UiAction inventory — AU3 macros were never ported). Parameters parse via `parseMacroParameters`; `RelativeTo` values match the space-stripped enum serialization in `data/commandParameters.ts` |
| `apps/sandbox/src/contexts/MacrosContext.tsx` | Macro data + panel state: `macros` array with mutation helpers (`addMacro` creates an empty macro — no AU3-style `END` terminator; import strips them, the runner skips any that arrive — plus `addCommandToMacro`/`deleteStep`/`clearSteps`/`moveStep`/`reorderStep`/`updateStepParameters`), panel open/placement (`isMacrosPanelOpen`, `macrosPanelSide`: `'left' | 'right' | 'bottom' | 'floating'`, right dock is the first-open default), and `editingMacroId` for the floating builder. Provider sits inside `DialogProvider` in `App.tsx`'s `ThemedApp` tree |
| `apps/sandbox/src/contexts/ClipPropertiesContext.tsx` | Clip properties panel state: open, placement (`'left' \| 'right' \| 'bottom' \| 'window'`, right dock first), and the target clip it was opened on; `openClipProperties(target)`. Provider sits inside `MacrosProvider` in `App.tsx` |
| `packages/components/src/DockPanel/DockPanel.tsx` | Generic side-dock host: `SidePanel` (position/resize) + `PanelHeader` (tabs/kebab/close). `EditorLayout` renders one on the left (Effects + Macros tabs) and, when the user picks "Dock right", one on the right (Macros only) |
| `packages/components/src/FloatingPanel/FloatingPanel.tsx` | Free-floating, non-modal panel host — same `PanelHeader` chrome as `DockPanel`, fixed-position and header-draggable (self-cleaning attach-on-mousedown listeners), z-index 9000 (above docks, below dialogs/menus at 10000). Hosts the Macros panel in its default floating placement; the tab kebab's Float / Dock left / right / bottom menu in `EditorLayout` moves it between this and the docks/drawer |
| `packages/components/src/MacrosPanel/MacrosPanel.tsx` | Dockable macro management panel — list rows with play (run on project) / save (run on files) / kebab (Edit, Rename, Export, Delete), plus Import / Create new macro. Hosts `NewMacroDialog`/`RenameMacroDialog` from `MacroManager/MacroDialogs.tsx` Keyboard: two tab groups (`macros-panel-actions`, `macros-panel`; `-end` twins when docked after the tracks via `placement`), the list a roving grid handled by ONE `handleListKeyDown`; rows are `role="group"` of three real buttons — see `docs/accessibility-architecture.md` → Macro manager |
| `packages/components/src/ClipPropertiesPanel/ClipPropertiesPanel.tsx` | Dockable "Clip properties" panel (2026-10-02): a controlled form for ONE clip — name, colour, start, length (end and source read-only), fade in/out length + shape preset, speed (%) — one callback per edit; numeric fields and the name commit on Enter/blur, Escape reverts; empty state when no clip resolves |
| `packages/components/src/MacroBuilderDialog/MacroBuilderDialog.tsx` | THE "Edit macro" window (2026-09-16, Figma `27 - Macro manager` 6875:33109) — non-modal, auto-saving, opened via `MacrosContext.editingMacroId` from `AppDialogs.tsx`. One shared header band (search on the left — the only filter; the category dropdown was removed 2026-09-28; macro name + kebab Rename/Export/Remove all steps/Delete on the right), then two panes (the command list a FIXED 280px since 2026-10-28 — the draggable splitter and its tab stop are gone, the divider is a line): a SINGLE-select command list (click selects and shows a ghost + button on the row; double-click, the + or Enter adds to the end; DRAG a command into the step list to place it — `onAddCommand`'s `atIndex` — shown as a ghost step in the list where it would land, the steps below renumbered, and as a chip at the pointer while outside the steps; the command stays selected after an add; multi-select and its selection bar removed 2026-09-29) and a Step/Command/Actions table (grip drag-reorder with live swap + edge auto-scroll, per-row pencil + ⋯ menu, parameters prettified display-only via `prettyParameters`, scrollbar gutter + matching header segment exist only while the table overflows — ResizeObserver). Footer: Run / Run on files… / Done Keyboard: five Tab stops whatever the lists hold; command list = roving single-select listbox, step list = roving grid with Cmd/Ctrl+arrow reorder and Delete; one key handler per region, on its container — see `docs/accessibility-architecture.md` → Edit macro window |
| `packages/components/src/MacroEditorDialog/MacroEditorDialog.tsx` | LEGACY — the pre-builder floating editor (card step list + stacked SelectCommandDialog picker), superseded by `MacroBuilderDialog` in the sandbox 2026-09-16 but kept exported for comparison/package consumers; its `EditStepDialog` is exported and reused by the builder as the schema-less parameters fallback. Retire alongside `MacroManager` (see backlog) |
| `packages/components/src/CommandParametersDialog/CommandParametersDialog.tsx` | Per-command macro parameter window (checkbox-gated optional rows, full-width required controls like Mode, Cancel/OK). Sibling `macroParams.ts` holds `parseMacroParameters`/`serializeMacroParameters` for the `Key="value", ...` string format. Opened by MacroBuilderDialog's row pencil when its `getCommandParameters` prop returns a schema |
| `apps/sandbox/src/data/commandParameters.ts` | Parameter schemas per command: hand-authored Audacity-flavored schemas for the common commands (incl. the Selection prototype entries), a deterministic name-seeded mock generator for the rest (themed pools by name heuristics), and `getDefaultParameters` used to seed new steps. `data/commands.ts` itself is the REAL AU4 action inventory (251 UiAction codes by module + 26 built-in effects as `effect:<slug>`) — see its header for provenance |
| `apps/sandbox/src/files/` | THE FILES PANEL (2026-11-30): `fileSources.ts` (desktop bridge / opened folders / folder input), `handleStore.ts`, `useFileBrowser.ts` (the panel's state and preview) held by `FileBrowserContext.tsx`'s provider, not by App, `decodeAudio.ts` (decode, clip building, decode cache; shared with `importAudio`), `aiff.ts`, `wav.ts` (PCM read by hand: AIFF because Chromium refuses it, WAV for speed), `planPlacement.ts` (pure: where files land), `useFileImport.ts` (place in one undo step), `fileDrag.ts` + `useFileDrop.ts` (drops on the canvas, Finder's included). Panel: components `FileBrowserPanel`, docked by `components/editor/FilesDockPanel.tsx`; shell side `apps/desktop/src/fileBridge.cjs` The panel itself: components `FileBrowserPanel/` — `FileBrowserPanel` (head, list or columns), `FileList` (one folder's rows), `FileBrowserColumns` (the bottom dock), `PreviewStrip` |
| `apps/sandbox/src/utils/clipWaveforms.ts` | `buildClipWaveforms(channel)` — display waveform + RMS for one audio channel: full-rate below 65,536 samples, otherwise single-pass decimation to interleaved [max, min] pairs (32,768 buckets) with per-bucket RMS at matching indices. Used by importAudio and useRecording's onRecordingComplete; the cap is derived from useZoomControls' MAX_CANVAS_WIDTH so any reachable zoom keeps ≥1.5 stored values per rendered pixel. RMS arrays MUST stay exactly the same length as their waveform arrays (ClipBody indexes both with the same geometry) |
| `apps/sandbox/src/components/ProjectToolbarContainer.tsx` | Wires `ProjectToolbar` — project menu (home/project/export/debug), mixer/audio-setup/marketplace triggers |
| `apps/sandbox/src/components/TransportToolbarContainer.tsx` | Wires `TransportToolbar` — playback/mode toggles, zoom, snap, timecode, master meter, toolbar-gripper drag |
| `packages/components/src/PreferencesModal/PreferencesModal.tsx` | 210-line scaffold — tab list + active-page routing — delegating to 10 page components in `PreferencesModal/pages/` (`GeneralPage`, `AppearancePage`, `AudioSettingsPage`, `PlaybackRecordingPage`, `SpectralDisplayPage`, `EditingPage`, `PluginsPage`, `CloudPage`, `ShortcutsPage`, `PlaceholderPage`) plus shared `TabGroupField.tsx`, `types.ts`, `menuItems.ts` |

---

## `any` Guardrail (`scripts/check-any.mjs`)

A dependency-free Node script that enforces a zero-untracked-`any` policy across `apps/sandbox/src/**` and `packages/*/src/**` (excluding `__tests__`, `*.test.*`, `dist`, and `node_modules`). It flags lines matching `: any\b`, `as any\b`, or `<any[,>]` unless the line also carries a `// justified:` comment explaining why the `any` is intentional (e.g. `// justified: Tone.js types incomplete — pending audio-package sweep`). A clean tree exits 0 and prints a file-count summary; violations exit 1 with `file:line: <line>` output and the message `every \`any\` needs a \`// justified:\` comment — see docs/codebase-map.md`. Run it with `pnpm guard:any` from the repo root. The script is also chained into `apps/sandbox`'s `test` script so it runs on every `pnpm test` invocation. ESLint adoption (`@typescript-eslint/no-explicit-any`) is the natural next step but is out of scope for this slice.

---

## Integration Tests

The sandbox app contains two integration test suites driven by a shared harness — both render real component trees (real reducer, real DOM) rather than isolated units.

| File | What it covers |
|---|---|
| `apps/sandbox/src/__tests__/integrationHarness.tsx` | Shared harness. `installJsdomStubs()` patches browser APIs jsdom lacks (`ResizeObserver`, `matchMedia`, `scrollTo`, `scrollIntoView`) that the app touches during a render. `renderApp()` renders the real `App` tree — clears `localStorage`, seeds `showWelcomeDialog: false` so the WelcomeDialog doesn't cover the chrome tests need, then renders. `renderCanvas()` renders `Canvas` inside a real provider stack (`PreferencesProvider`, `ThemeProvider`, `AccessibilityProfileProvider` with the real `'au4-tab-groups'` profile, `TracksProvider` seeded via `initialTracks`, `SpectralSelectionProvider`). Also imports `'fake-indexeddb/auto'` (registers a global IndexedDB shim, deliberately not in the shared vitest `setupFiles` so unit tests stay unaffected). |
| `apps/sandbox/src/__tests__/audioMock.ts` | `vi.mock('@audacity-ui/audio', () => audioMockFactory())` factory — kept in its own module (not `integrationHarness.tsx`) to avoid a circular-import deadlock with that file's `import App from '../App'`. Builds a self-populating `Proxy` of `vi.fn()`s: methods the app depends on for a sane return shape (`getIsPlaying`, `getClipBuffer`, `exportBuffersAsWav`, `mixdown`, `generateTone`, etc.) are pre-seeded with typed stubs; any other method the app calls gets a bare `vi.fn()` on first access, so the mock surface can't silently drift from what the app actually calls. No `Tone.Synth`/`Tone.Sampler` stubs — the real `@audacity-ui/audio` package (and Tone.js) is replaced wholesale, not partially stubbed. |
| `apps/sandbox/src/__tests__/App.integration.test.tsx` | Full-app seam suite via `renderApp()` — 5 tests: app boot (renders project chrome), Preferences modal (Cmd+, opens it, every nav page renders), Theme (switching to Dark re-themes the tree and persists to `localStorage`), Loop (toggling Loop drives the audio stub and marks the button active), and Transport toolbar positions (gripper-drag through docked-top → floating → docked-bottom → docked-top). |
| `apps/sandbox/src/__tests__/Canvas.integration.test.tsx` | Canvas/track/clip seam suite via `renderCanvas()` — 6 tests: clip selection (header click selects, body click on an unselected clip deselects), Shift+Click time-selection scope (extends a selection scoped to the tracks the gesture spans), track ArrowDown navigation (focus moves to the next track), Cmd+ArrowDown reorder + Meta-release overlap resolution (moves the selected clip to the next track, then trims the overlapped neighbor), keyboard trim (`[` shrinks the focused clip by the 0.1s step), and Tab roving between clips. |

Run both suites with `pnpm --filter @audacity-ui/sandbox test` (alongside the rest of the sandbox unit tests); run everything including `@audacity-ui/components` with `pnpm test` from the repo root.

---

## Big-and-Scary Files (Known Debt)

These are not-yet-decomposed monoliths. They work but are prime targets for future extraction.

| File | What it owns |
|---|---|
| `apps/sandbox/src/App.tsx` (1244 lines) | Application root — provider tree, routing, and remaining orchestration. The cloud-load flow, menu wiring, and wheel-zoom/scroll sync that used to be inline here are now extracted (`useProjectLifecycle`, `useMenuDefinitions` + `useElectronMenuBridge`, `useCanvasScrollSync` — see "App.tsx orchestration hooks" above), along with `PlaybackContext`, `LoopRegionContext`, `useMasterMeter`, `useAudioDeviceMenu`, `usePlugins`, and the toolbar prop-wiring in `ProjectToolbarContainer`/`TransportToolbarContainer`. Remaining bulk is provider-tree assembly and the local state that still fans out to those extracted pieces |
| `apps/sandbox/src/components/EditorLayout.tsx` (1178 lines, down from 2170) | Editor chrome composition root: context wiring (`useTracks`, `usePlayback`, `useLoopRegionContext`, `useContextMenus`, `useMuseHub`, etc.) + layout scaffolding (effects panel / track control side panel / timeline ruler row / canvas + rulers row / bottom drawer / menus-modals) + `Canvas`/`TrackControlPanel`/`VerticalRulerPanel` prop assembly. Everything with independently-testable logic is extracted: presentational dedup → `components/editor/` (`LoopRegionStalks`, `PunchPointIndicator`, `EditorBottomDrawer`, `TrackEffectsPanel`), interaction bundles → hooks (`useMeasuredWidth`, `useRulerFlyout`, `useTimelineRulerInteractions`, `useTrackPanelHandlers`, plus the effect hooks above), pure logic → `utils/focusRouting.ts` + `utils/trackManagement.ts`. Remaining bulk is JSX layout structure and per-track-panel prop wiring inside the `state.tracks.map(...)` loop — further reduction needs a selection/focus context (separate project), same as before |
| `apps/sandbox/src/components/Canvas.tsx` (771 lines) | Track/clip/label interaction dispatcher (renders no `<canvas>`). Grid → `GridOverlay`, split tool → `useSplitTool`, geometry → `utils/canvasGeometry`, pointer handlers → `useCanvasPointerHandlers`, track-nav keyboard → `useTrackKeyboardHandlers`, and the per-track render loop → `components/canvas/CanvasTrackList.tsx` are now extracted. Remaining bulk is state wiring across those pieces |
| `apps/sandbox/src/components/canvas/CanvasTrackList.tsx` (774 lines) | The per-track render loop extracted from Canvas.tsx — still coupled to ~10 tracks-reducer dispatch types directly (clip move/trim/stretch, label update, envelope points, etc.) rather than going through a narrower prop interface. This is a deliberate verbatim relocation, not new debt: reducing it needs the same Context-slicing change Canvas.tsx would have needed |

---

## Existing Deep-Dive Docs (`docs/`)

| File | What it covers |
|---|---|
| `accessibility-architecture.md` | Roving tabindex hooks, tab group system, keyboard navigation patterns, WCAG compliance |
| `keyboard-handlers-map.md` | Complete map of every keyboard handler and where it lives |
| `automation-overlay-states.md` | 6 automation overlay visual states (envelope mode × selection × time-selection) |
| `clip-styling-states.md` | 10 combined clip visual states (selection × hover × time-selection × envelope mode) |
| `label-interactions.md` | Label selection, deletion, track expansion, and drag behavior |
| `spectral-selection.md` | Spectral selection model and rendering |
| `waveform-envelope-scaling.md` | How the envelope curve scales waveform rendering; non-linear dB math |
| `track-view-navigation.md` | Track view keyboard navigation and scroll behavior |
| `design-system-architecture.md` | Monorepo design system roadmap and package structure plan |
| `clip-interactions.md` | Clip interaction model (drag, trim, stretch, selection) |
| `debugging-protocol.md` | Debugging workflow and conventions |
| `playback-tracking.md` | Playhead and playback position tracking |

- `packages/tokens/src/index.ts` — `darkColors` (2026-10-06): a DARK RAMP 100–900 for every chromatic hue, by ROLE (200 fill, 500 border, 700 solid, 800 icon/heading in both modes): 100–600 the hue's 700 mixed into midnight-200 at `DARK_RAMP_MIX`, 700 itself, 800/900 the hue's 400/300; `darkTints` / `lightTints` are the 200/500/800 of each. Written out as literals; `darkRampOf` is the recipe and the tokens test pins them to it. Slate and midnight are the neutral ramps as they are.
