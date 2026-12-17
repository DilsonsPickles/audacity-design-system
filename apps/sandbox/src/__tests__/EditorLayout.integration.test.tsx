// EditorLayout characterization suite — extends the integration net to cover
// the drawer / timeline-ruler / track-management blocks EditorLayout.tsx
// owns BEFORE the decomposition (docs/superpowers/specs/2026-07-11-editor-layout-decomposition-design.md,
// Phase 0). Renders the real App tree via renderApp() (same harness as
// App.integration.test.tsx). These are characterization tests: expectations
// bend to the observed behavior of the current source, not the other way
// around — preserve-not-fix quirks (e.g. the `close-mixer-panel` window
// CustomEvent, the dual mixer-open flags) are asserted as contract.
//
// audioMockFactory MUST come from './audioMock' (not './integrationHarness')
// — see audioMock.ts's header comment for the circular-import deadlock this
// avoids.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, waitFor, within } from '@testing-library/react';

import { audioMockFactory } from './audioMock';
import { renderApp } from './integrationHarness';

vi.mock('@audacity-ui/audio', () => audioMockFactory());

// useRecording (apps/sandbox/src/hooks/useRecording.ts) constructs its own
// sandbox-local RecordingManager (apps/sandbox/src/utils/RecordingManager.ts)
// on mount and calls startMonitoring() — this is a SEPARATE boundary from
// '@audacity-ui/audio' above (RecordingManager imports the real 'tone'
// package directly, it isn't reached through the audio package), so mocking
// '@audacity-ui/audio' alone doesn't stop it. Left unmocked, every renderApp()
// in this file makes a real `new Tone.UserMedia()` call, which throws
// synchronously in jsdom ("param must be an AudioParam" — jsdom has no
// AudioParam) deep inside Tone's Gain/Volume construction; useRecording's
// try/catch swallows it, so tests still pass, but every render dumps a full
// Tone.js stack trace to stderr. That's noise today, but it's also a latent
// footgun: the tests are only "safe" because Tone happens to fail fast and
// synchronously in this environment — if a future Tone.js version changes
// that (e.g. starts failing async, or succeeds and spins up a real
// setInterval-driven meter loop), these tests would start leaking timers or
// hanging. Mocking the class at the RecordingManager module boundary (rather
// than mocking 'tone' itself) is the narrower, more robust fix: it matches
// the audioMock.ts pattern (mock at the boundary the app calls, not the
// third-party internals), and it only needs to satisfy the handful of
// methods useRecording/usePlaybackControls/useAudioDeviceMenu actually call
// on the instance, not Tone's entire Recorder/Meter/UserMedia/Waveform
// surface.
vi.mock('../utils/RecordingManager', () => ({
  RecordingManager: class RecordingManagerMock {
    async startMonitoring(): Promise<void> {}
    async startRecording(): Promise<void> {}
    async stopRecording(): Promise<void> {}
    getIsMonitoring(): boolean {
      return false;
    }
    dispose(): void {}
    getInputLevelDb(): number | null {
      return null;
    }
    static setInputGain(): void {}
    static setInputDevice(): void {}
    static getInputDevice(): string | null {
      return null;
    }
    static describeMicError(): string {
      return '';
    }
    static setInputMonitoring(): void {}
    static setIdleMetering(): void {}
    static setMonitoringCutHandler(): void {}
    static async outputIsSpeakers(): Promise<boolean> { return false; }
    static getInputGain(): number {
      return 1;
    }
    static async getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
      return [];
    }
    static async getAudioOutputDevices(): Promise<MediaDeviceInfo[]> {
      return [];
    }
  },
}));

// AudioEngineContext.tsx constructs real Tone.js audio nodes at two call
// sites: updateEffectChains's `new Tone.Reverb(...)` (a plain useEffect with
// no try/catch, reached whenever Generate Tracks' fixed seed data — track
// index 0's enabled Reverb effect — is present) and createSynth's
// `new Tone.PolySynth(...)`/`new Tone.PluckSynth(...)` (reached by
// onPlayNote, e.g. clicking in the piano-roll grid). Both build a real
// Gain/Param graph that needs a working Web Audio AudioParam, which jsdom
// doesn't provide (same root incompatibility as the RecordingManager/
// Tone.UserMedia gap documented above).
//
// playMidiNote's own try/catch swallows the synth path's failure, so it
// doesn't fail a test outright — but createSynth's catch block ALSO retries
// `new Tone.PolySynth(Tone.Synth, ...)` on failure, so every failed call
// attempts real Tone construction twice, and each attempt starts Tone's
// global Transport/context machinery (setInterval-driven ticking) before
// failing partway through — machinery that's never torn down (construction
// never completed, so .dispose() never runs) and keeps ticking for the rest
// of this test FILE's run, degrading every subsequent test's timing and
// producing exactly the kind of "occasionally too slow to settle within a
// waitFor" flakiness this suite was chasing before both call sites were
// stubbed. Reverb was uncaught-fatal; the synths were "only" a slow leak —
// both get the same narrow fix (stub the specific export, not all of
// 'tone'), in the same spirit as the RecordingManager mock above.
vi.mock('tone', async (importOriginal) => {
  const actual = await importOriginal<typeof import('tone')>();
  class ReverbStub {
    decay = 1.5;
    preDelay = 0.01;
    wet = { value: 1 };
    toDestination(): this {
      return this;
    }
    connect(): this {
      return this;
    }
    disconnect(): this {
      return this;
    }
    dispose(): this {
      return this;
    }
    generate(): Promise<this> {
      return Promise.resolve(this);
    }
  }
  class SynthStub {
    volume = { value: 0 };
    // PolySynth's real constructor takes a voice class + options
    // (`new Tone.PolySynth(Tone.AMSynth, {...})`) — accept and ignore both.
    constructor(..._args: unknown[]) {
      void _args;
    }
    toDestination(): this {
      return this;
    }
    triggerAttackRelease(): this {
      return this;
    }
    dispose(): this {
      return this;
    }
  }
  return {
    ...actual,
    Reverb: ReverbStub,
    PolySynth: SynthStub,
    PluckSynth: SynthStub,
    // Voice-type markers passed as PolySynth's first constructor arg —
    // AMSynth/FMSynth/DuoSynth/MembraneSynth/MetalSynth/Synth are never
    // instantiated directly in AudioEngineContext, only referenced by
    // identity, so stubbing them to the same no-op class is safe.
    AMSynth: SynthStub,
    FMSynth: SynthStub,
    DuoSynth: SynthStub,
    MembraneSynth: SynthStub,
    MetalSynth: SynthStub,
    Synth: SynthStub,
  };
});

afterEach(cleanup);

// This suite renders the full App tree (real canvas/waveform painting,
// real reducer, 4-5 real tracks) and drives multi-step UI sequences
// (open drawer -> add track -> focus -> switch tabs -> close x2, or
// duplicate-track -> group -> ungroup x3) — measured 2-8s per test even on
// a healthy run. The Vitest default 5000ms test timeout is tight enough to
// occasionally trip on slower/loaded machines despite every test settling
// correctly; give the whole file real headroom rather than fight it
// per-test.
// (It was briefly 60 s while the file's fake-indexeddb retention made the
// GC grind late in the file — CI measured a 32 s test on 2026-11-12. That
// retention is fixed: renderApp() purges fake-indexeddb between tests —
// see purgeFakeIndexedDB() in integrationHarness.tsx — and per-test heap
// is flat again, so the budget is back to the vitest config's 30 s.)
vi.setConfig({ testTimeout: 30000 });

// ---------------------------------------------------------------------------
// Shared helpers
// ---------------------------------------------------------------------------

/**
 * Runs `fn` up to `attempts` times, swallowing thrown errors on all but the
 * last attempt. Used to wrap the multi-step "seed tracks" flows below
 * against the async createNewProject() -> RESET_STATE race documented on
 * gotoProject() — a race whose window varies enough that even a single
 * settle-and-recheck isn't always enough for the FIRST attempt's own
 * waitFor calls to succeed within their default timeout.
 */
async function retrying(fn: () => Promise<void>, attempts = 3): Promise<void> {
  for (let i = 0; i < attempts; i++) {
    try {
      await fn();
      return;
    } catch (err) {
      if (i === attempts - 1) throw err;
    }
  }
}

/**
 * Boots the app straight to the Project tab, past the point every seam
 * below needs (timeline ruler + track panel rendered). Mirrors the
 * `fireEvent.click(container.querySelector('[data-project-tab-new]') as HTMLElement); await waitFor(...)` sequence
 * repeated in App.integration.test.tsx.
 */
async function gotoProject(rendered: ReturnType<typeof renderApp>): Promise<void> {
  const { container } = rendered;
  fireEvent.click(container.querySelector('[data-project-tab-new]') as HTMLElement);
  await waitFor(() => expect(container.querySelector('.timeline-ruler')).toBeTruthy());

  // Navigating to Project with no currentProjectId fires an ASYNC chain
  // (ProjectToolbarContainer.tsx onMenuItemClick -> App.tsx's
  // createNewProject -> `await saveProject(...)` then
  // `dispatch({ type: 'RESET_STATE' })`) that the ruler's appearance does
  // NOT wait for — EditorLayout renders as soon as activeMenuItem
  // !== 'home', independent of that promise settling. Every test in this
  // file that seeds tracks right after gotoProject() races this: if
  // RESET_STATE lands after the seed, it silently wipes the tracks back
  // to empty (observed as intermittent `trackPanelNames(container) ===
  // []` failures). A fixed 250ms yield covered it locally and lost on a
  // slow CI runner (three "Track management" tests, 2026-10-23/25), so
  // since 2026-10-25 this WAITS FOR THE BOOTSTRAP TO SETTLE: App stamps
  // the editor wrapper with `data-project-id` once createNewProject has
  // dispatched RESET_STATE and set the id — a deterministic signal — and
  // one macrotask after it lets that dispatch's render flush.
  // The IndexedDB write behind it is slow on GitHub's runner — a 5 s cap
  // was hit there (2026-10-25); the suite's testTimeout is 30 s to match
  await waitFor(() => expect(container.querySelector('[data-project-id]')).toBeTruthy(), { timeout: 15000 });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

/**
 * Drives the real Help › Debug panel… -> "Generate Tracks" -> Close flow (same UI path
 * App's own DebugPanel exposes) to seed N deterministic tracks: 4 audio
 * tracks named "Track 1".."Track 4" with ids 1..4, one clip each with ids
 * 1, 11, 21, 31 (clip id = trackIterationIndex*10+1 — see AppDialogs.tsx
 * onGenerateTracks). Clip start/duration are Math.random()-seeded in the
 * source (deliberately not characterized here — only the deterministic ids
 * and names are relied on), so no test in this file asserts exact clip
 * pixel geometry from generated tracks.
 */
async function generateTracks(container: HTMLElement, getByText: (text: string) => HTMLElement): Promise<void> {
  await retrying(async () => {
    // Help › Debug panel… (the Debug tab's job since 2026-11-11)
    fireEvent.click(getByText('Help'));
    fireEvent.click(getByText('Debug panel...'));
    const overlay = await waitFor(() => {
      const el = container.querySelector('.dialog-overlay');
      if (!el) throw new Error('Debug dialog did not open');
      return el as HTMLElement;
    });
    fireEvent.click(within(overlay).getByText('Generate Tracks'));
    fireEvent.click(within(overlay).getByText('Close'));
    await waitFor(() => expect(container.querySelector('.dialog-overlay')).toBeFalsy());
    await waitFor(() => expect(trackPanelNames(container).length).toBeGreaterThan(0));

    // Defends against the async createNewProject() -> RESET_STATE race
    // documented on gotoProject(): if that dispatch lands AFTER the
    // SET_TRACKS above (rather than before, which gotoProject's
    // settle-wait is meant to prevent but doesn't 100% guarantee under
    // load), it silently wipes the tracks back to [] a moment later.
    // Re-check after a further real-time settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    if (trackPanelNames(container).length === 0) {
      throw new Error('tracks vanished after Generate Tracks (createNewProject race) — retrying');
    }
  });
}

function trackPanels(container: HTMLElement): HTMLElement[] {
  // Tracks only: the master row's header is drawn by the same component
  return Array.from(container.querySelectorAll('.track-control-panel[data-track-panel-index]')) as HTMLElement[];
}

function trackPanelNames(container: HTMLElement): string[] {
  return trackPanels(container).map(
    (p) => p.querySelector('.track-control-panel__track-name-text')?.textContent ?? '',
  );
}

function trackMenuButton(container: HTMLElement, index: number): HTMLButtonElement {
  const panel = trackPanels(container)[index];
  if (!panel) throw new Error(`track panel ${index} not found`);
  const btn = panel.querySelector('[aria-label="Track menu"]');
  if (!btn) throw new Error(`Track menu button not found on panel ${index}`);
  return btn as HTMLButtonElement;
}

/** Finds an open ContextMenu's item by its exact visible label. Every
 *  context menu in this app (clip / track / ruler) renders items with
 *  role="menuitem", and only one menu is ever open at a time in these
 *  tests (each interaction below closes its menu before opening another). */
function menuItem(_container: HTMLElement, label: string): HTMLElement {
  // By the item's LABEL — a row also carries its chord. The menu portals
  // to document.body (2026-11-17); the param is kept for the call sites.
  const item = Array.from(document.querySelectorAll('[role="menuitem"]')).find(
    (el) => (el.querySelector('.context-menu-item-label') ?? el).textContent?.trim() === label,
  );
  if (!item) throw new Error(`menu item "${label}" not found`);
  return item as HTMLElement;
}

/**
 * Clicks whatever `getEl()` resolves to, retrying (via waitFor) until it
 * stops throwing. Element getters like clipMenuButton/menuItem throw
 * synchronously when their target isn't in the DOM yet — on this app's full
 * tree (5 tracks, real canvas/waveform rendering) a menu open/close occasionally
 * needs an extra tick to settle between one interaction and the next, so a
 * bare `fireEvent.click(getEl())` is intermittently flaky. This is the
 * retry-safe equivalent used everywhere this file drives a menu.
 */
async function clickWhenReady(getEl: () => HTMLElement): Promise<void> {
  await waitFor(() => {
    fireEvent.click(getEl());
  });
}

function clipEl(container: HTMLElement, clipId: number): HTMLElement {
  const el = container.querySelector(`[data-clip-id="${clipId}"]`);
  if (!el) throw new Error(`clip element ${clipId} not found`);
  return el as HTMLElement;
}

function clipHeaderEl(container: HTMLElement, clipId: number): HTMLElement {
  const el = container.querySelector(`[data-clip-id="${clipId}"] .clip-header`);
  if (!el) throw new Error(`.clip-header for clip ${clipId} not found`);
  return el as HTMLElement;
}

/** Reads whether the "Ungroup clips" item is enabled for the clip whose
 *  menu is CURRENTLY open — the only DOM-observable signal of
 *  `clip.groupId` (no groupId is ever stamped into the DOM directly). */
/** The command palette's row for a menu command (⌘P, typed, found by
 *  label) — the Edit menu's Group / Ungroup clips are reached this way
 *  since the clip menu lost them to the Figma frame (2026-10-14). The
 *  palette carries each row's enabled state (aria-disabled). */
async function paletteRow(label: string): Promise<HTMLElement> {
  fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', metaKey: true });
  const palette = await waitFor(() => {
    const p = document.body.querySelector<HTMLElement>('[data-command-palette]');
    if (!p) throw new Error('palette not open yet');
    return p;
  });
  const input = palette.querySelector<HTMLInputElement>('.search-field__input')!;
  fireEvent.change(input, { target: { value: label } });
  return waitFor(() => {
    const row = Array.from(palette.querySelectorAll<HTMLElement>('[role="option"]')).find((r) => r.textContent?.includes(label));
    if (!row) throw new Error(`palette row "${label}" not found`);
    return row;
  });
}
async function paletteRowEnabled(label: string): Promise<boolean> {
  const row = await paletteRow(label);
  const enabled = row.getAttribute('aria-disabled') !== 'true';
  fireEvent.keyDown(document.body.querySelector('[data-command-palette] .search-field__input')!, { key: 'Escape' });
  await waitFor(() => expect(document.body.querySelector('[data-command-palette]')).toBeNull());
  return enabled;
}
async function runFromPalette(label: string): Promise<void> {
  const row = await paletteRow(label);
  expect(row.getAttribute('aria-selected')).toBe('true');
  fireEvent.keyDown(document.body.querySelector('[data-command-palette] .search-field__input')!, { key: 'Enter' });
  await waitFor(() => expect(document.body.querySelector('[data-command-palette]')).toBeNull());
}

async function addTrackType(
  container: HTMLElement,
  type: 'Mono' | 'Stereo' | 'Label' | 'MIDI',
): Promise<void> {
  const countBefore = trackPanels(container).length;
  await retrying(async () => {
    // AddTrackFlyout stays open after a selection (its own comment:
    // "Don't close flyout - let user click outside or press Escape" —
    // lets a user add several tracks in a row without reopening the
    // menu). The "Add new" button's click handler TOGGLES
    // `addTrackFlyoutOpen`, so calling this helper a second time (or
    // retrying) while it's still open from a previous call would close
    // it instead of reopening it — Escape first so every attempt starts
    // from the same (closed) state.
    fireEvent.keyDown(document, { key: 'Escape' });

    const addButton = container.querySelector('.track-control-side-panel__header button');
    if (!addButton) throw new Error('"Add new" button not found');
    fireEvent.click(addButton);
    const flyout = await waitFor(() => {
      const el = container.querySelector('.add-track-flyout__body');
      if (!el) throw new Error('Add-track flyout did not open');
      return el as HTMLElement;
    });
    fireEvent.click(within(flyout).getByText(type));
    await waitFor(() => expect(trackPanels(container).length).toBeGreaterThan(countBefore));

    // Same async createNewProject() -> RESET_STATE race documented on
    // gotoProject() can wipe a track added here too (observed
    // empirically — this isn't specific to Generate Tracks). Re-check
    // after a further real-time settle.
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 100));
    });
    if (trackPanels(container).length <= countBefore) {
      throw new Error('added track vanished (createNewProject race) — retrying');
    }
  });
}

// ---------------------------------------------------------------------------
// Bottom drawer (EditorLayout.tsx ~1709-2055)
// Seam: mixer-open flag (mixerPanelOpen, driven by the "Mixer" toolbar
// button + the `close-mixer-panel` window CustomEvent contract), piano-roll
// auto-open (useAutoOpenPianoRoll firing off TrackControlPanel focus on a
// MIDI track), tab switching/auto-switch (useDrawerTabAutoSwitch), and the
// two independent close paths.
// ---------------------------------------------------------------------------

/** THE MIXER BUTTON IS HIDDEN BY DEFAULT since 2026-11-11 (Customise toolbar
 *  brings it back), so the tests open the mixer by its key, M */
function openMixer() {
  (document.activeElement as HTMLElement | null)?.blur?.();
  fireEvent.keyDown(document.body, { key: 'm', code: 'KeyM' });
}

describe('Bottom drawer', () => {
  it('opens with one mixer channel per non-label track; a MIDI track focus opens Piano roll as a second tab; both close paths remove the drawer', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    // --- Open Mixer via the real toolbar button ---
    openMixer();

    const panelHeader = await waitFor(() => {
      const el = container.querySelector('.panel-header');
      if (!el) throw new Error('drawer did not open');
      return el as HTMLElement;
    });

    const tabLabels = () =>
      Array.from(panelHeader.querySelectorAll('.panel-header__tab-label')).map((el) => el.textContent);
    const activeTabLabel = () =>
      panelHeader.querySelector('[role="tab"][aria-selected="true"] .panel-header__tab-label')?.textContent;

    // Closing lives in the active tab's kebab menu (no header close
    // button by design) — open the kebab, click the "Close" item.
    const closeViaKebab = (tabLabel: string) => {
      fireEvent.click(panelHeader.querySelector(`[aria-label="${tabLabel} menu"]`)!);
      const closeItem = Array.from(
        document.querySelectorAll('.context-menu-item, [role="menuitem"]'),
      ).find((el) => el.textContent?.trim() === 'Close');
      fireEvent.click(closeItem!);
    };

    expect(tabLabels()).toEqual(['Mixer']);
    expect(activeTabLabel()).toBe('Mixer');

    // One channel per non-label generated track (4) + the always-present
    // Master channel — MixerPanel.tsx appends Master last.
    await waitFor(() => {
      const names = Array.from(container.querySelectorAll('.mixer-channel__track-name-text')).map(
        (el) => el.textContent,
      );
      expect(names).toEqual(['Track 1', 'Track 2', 'Track 3', 'Track 4', 'Master']);
    });

    // --- Add a MIDI track and focus its control panel — the auto-open
    // path (useAutoOpenPianoRoll fires off SET_FOCUSED_TRACK landing on a
    // 'midi' track; no MIDI clip is required for the drawer to open). ---
    await addTrackType(container, 'MIDI');
    await waitFor(() => expect(trackPanelNames(container)).toContain('MIDI 1'));

    const midiPanel = container.querySelector('[aria-label="MIDI 1 track controls"]') as HTMLElement;
    expect(midiPanel).toBeTruthy();
    act(() => {
      midiPanel.focus();
    });

    // useDrawerTabAutoSwitch: piano-roll "just opened" wins the tab race
    // and becomes active even though Mixer is still open underneath it.
    await waitFor(() => {
      expect(tabLabels()).toEqual(['Mixer', 'Piano roll']);
      expect(activeTabLabel()).toBe('Piano roll');
    });

    // --- Tab switching: click back to Mixer, then forward to Piano roll ---
    const mixerTab = Array.from(panelHeader.querySelectorAll('[role="tab"]')).find(
      (t) => t.querySelector('.panel-header__tab-label')?.textContent === 'Mixer',
    ) as HTMLElement;
    fireEvent.click(mixerTab);
    expect(activeTabLabel()).toBe('Mixer');

    const pianoRollTab = Array.from(panelHeader.querySelectorAll('[role="tab"]')).find(
      (t) => t.querySelector('.panel-header__tab-label')?.textContent === 'Piano roll',
    ) as HTMLElement;
    fireEvent.click(pianoRollTab);
    expect(activeTabLabel()).toBe('Piano roll');

    // --- Close path 1: the Piano roll tab's kebab menu "Close" item
    // dispatches SET_PIANO_ROLL_OPEN(false) directly — no CustomEvent
    // involved. useDrawerTabAutoSwitch then falls the active tab back
    // to Mixer since it's still open. ---
    closeViaKebab('Piano roll');
    await waitFor(() => {
      expect(tabLabels()).toEqual(['Mixer']);
      expect(activeTabLabel()).toBe('Mixer');
    });

    // --- Close path 2: the Mixer tab's kebab "Close" dispatches the
    // `close-mixer-panel` window CustomEvent (EditorBottomDrawer
    // closeTab) — App's useMixerPanelListener is the only thing that
    // turns that into mixerPanelOpen=false. Asserting the drawer
    // actually disappears proves that listener is wired end-to-end,
    // not just that the event was dispatched. ---
    closeViaKebab('Mixer');
    await waitFor(() => expect(container.querySelector('.panel-header')).toBeFalsy());
  });

  it('resizes via PanelHeader top-edge drag (document mousemove/mouseup), clamped to the 144px floor', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    openMixer();
    const panelHeader = await waitFor(() => {
      const el = container.querySelector('.panel-header');
      if (!el) throw new Error('drawer did not open');
      return el as HTMLElement;
    });
    // (the header heads one of the drawer's panels since 2026-11-10)
    const drawer = panelHeader.closest('[data-bottom-drawer]') as HTMLElement;

    // Default drawerHeight is 376 (EditorLayout.tsx useState) — jsdom's
    // getBoundingClientRect defaults to an all-zero rect, so a mousemove at
    // clientY<=4 (RESIZE_ZONE) primes `inResizeZone`, and the following
    // mousedown at the same point starts the drag (PanelHeader.tsx).
    expect(drawer.style.height).toBe('376px');
    fireEvent.mouseMove(panelHeader, { clientY: 2 });
    fireEvent.mouseDown(panelHeader, { clientY: 2 });

    // Drag DOWN (increasing clientY) shrinks the drawer — delta = startY -
    // clientY is negative — staying well inside the [144, innerHeight*0.5]
    // clamp so the math is unambiguous (moving up by the same amount would
    // hit the 50vh ceiling in jsdom's default 768px innerHeight).
    fireEvent.mouseMove(document, { clientY: 52 });
    expect(drawer.style.height).toBe('326px');

    fireEvent.mouseUp(document);

    // Listener lifecycle: a further document mousemove after mouseup must
    // NOT keep resizing (onUp removes both listeners).
    fireEvent.mouseMove(document, { clientY: 300 });
    expect(drawer.style.height).toBe('326px');
  });

  it('the keyboard map opens from the command palette, built from the Shortcuts page; Escape closes it (2026-10-13)', async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    expect(document.body.querySelector('[data-keyboard-map]')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', metaKey: true });
    const palette = await waitFor(() => {
      const p = document.body.querySelector<HTMLElement>('[data-command-palette]');
      if (!p) throw new Error('not yet');
      return p;
    });
    const input = palette.querySelector<HTMLInputElement>('.search-field__input')!;
    fireEvent.change(input, { target: { value: 'keyboard map' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    const map = await waitFor(() => {
      const m = document.body.querySelector<HTMLElement>('[data-keyboard-map]');
      if (!m) throw new Error('not yet');
      return m;
    });
    // The brackets, bound plain, are lit; the palette's own chord is on P with Cmd
    expect(map.querySelector('[data-key="["]')?.className).toContain('keyboard-map__key--bound');
    fireEvent.click(map.querySelector('[data-state="cmd"]')!);
    expect(map.querySelector('[data-key="P"]')?.className).toContain('keyboard-map__key--bound');
    // A non-modal window (2026-10-13): Escape closes it while it is the
    // window in use — a real click on the chip focuses it; here by hand
    act(() => { map.querySelector<HTMLElement>('[data-state="cmd"]')!.focus(); });
    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => expect(document.body.querySelector('[data-keyboard-map]')).toBeNull());
  });

  it('Cmd+P opens the command palette; typing "go to" and Enter opens Go to… on the playhead; Escape leaves it (2026-10-13)', async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    expect(document.body.querySelector('[data-command-palette]')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'p', code: 'KeyP', metaKey: true });
    const palette = await waitFor(() => {
      const p = document.body.querySelector<HTMLElement>('[data-command-palette]');
      if (!p) throw new Error('not yet');
      return p;
    });
    const input = palette.querySelector<HTMLInputElement>('.search-field__input')!;
    fireEvent.change(input, { target: { value: 'go to' } });
    expect(palette.querySelector('[role="option"][aria-selected="true"]')?.textContent).toContain('Go to');
    fireEvent.keyDown(input, { key: 'Enter' });
    const dialog = await waitFor(() => {
      const d = document.body.querySelector<HTMLElement>('.go-to-dialog');
      if (!d) throw new Error('not yet');
      return d;
    });
    expect(document.body.querySelector('[data-command-palette]')).toBeNull();
    const timecode = dialog.querySelector<HTMLElement>('[data-go-to-dialog] .timecode')!;
    expect(timecode.getAttribute('aria-label')).toBe('Playhead position');
    fireEvent.keyDown(timecode, { key: 'Escape' });
    await waitFor(() => expect(document.body.querySelector('.go-to-dialog')).toBeNull());
  });

  it('Cmd+= zooms in and Cmd+- zooms out (2026-10-12, the real app\'s Ctrl+= / Ctrl+-): a clip grows and shrinks on screen', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'MIDI');
    await waitFor(() => expect(trackPanelNames(container)).toContain('MIDI 1'));
    // A clip to measure: the time-selection → "Create Empty MIDI Clip"
    // path the piano-roll test below uses
    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseDown(pointerContainer, { clientX: 200, clientY: 50, button: 2 });
    fireEvent.contextMenu(pointerContainer, { clientX: 200, clientY: 50 });
    await clickWhenReady(() => menuItem(container, 'Create Empty MIDI Clip'));
    const clip = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('[data-clip-id]');
      if (!el) throw new Error('clip not created');
      return el;
    });
    const widthPx = () => parseFloat(clip.style.width);
    const start = widthPx();
    expect(start).toBeGreaterThan(0);

    fireEvent.keyDown(document.body, { key: '=', code: 'Equal', metaKey: true });
    await waitFor(() => expect(widthPx()).toBeGreaterThan(start));
    const zoomedIn = widthPx();

    fireEvent.keyDown(document.body, { key: '-', code: 'Minus', metaKey: true });
    await waitFor(() => expect(widthPx()).toBeLessThan(zoomedIn));
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus', metaKey: true });
    await waitFor(() => expect(widthPx()).toBeLessThan(start));
    // '+' is what Shift+= types: it zooms in too
    fireEvent.keyDown(document.body, { key: '+', code: 'Equal', metaKey: true, shiftKey: true });
    await waitFor(() => expect(widthPx()).toBeGreaterThanOrEqual(start - 0.01));
  });

  it('arrows inside a keyboard-opened context menu walk its items and never move the track focus (2026-10-12)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    // A track ABOVE the clip's, so the arrow fallback has somewhere to
    // step to: Mono 1 first, then the MIDI track (index 1, and focused,
    // being the last added)
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'MIDI');
    await waitFor(() => expect(trackPanelNames(container)).toContain('MIDI 1'));
    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });
    // On the MIDI row: TOP_GAP 2 + Mono's 114 + TRACK_GAP 2, then 50 in
    const y = 2 + 114 + 2 + 50;
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: y, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: y });
    fireEvent.mouseUp(document, { clientX: 300, clientY: y });
    fireEvent.mouseDown(pointerContainer, { clientX: 200, clientY: y, button: 2 });
    fireEvent.contextMenu(pointerContainer, { clientX: 200, clientY: y });
    await clickWhenReady(() => menuItem(container, 'Create Empty MIDI Clip'));
    const clip = await waitFor(() => {
      const el = container.querySelector<HTMLElement>('[data-clip-id]');
      if (!el) throw new Error('clip not created');
      return el;
    });
    // Select it (its track is then the "selected clip's track" the arrow
    // fallback steps from) and open its menu by keyboard
    fireEvent.click(clipHeaderEl(container, Number(clip.getAttribute('data-clip-id'))));
    act(() => { clip.focus(); });
    fireEvent.keyDown(clip, { key: 'F10', shiftKey: true });
    const items = await waitFor(() => {
      const list = Array.from(document.querySelectorAll<HTMLElement>('[role="menu"] [role="menuitem"]:not([aria-disabled="true"])'));
      if (list.length < 2 || document.activeElement !== list[0]) throw new Error('menu not open on its first item yet');
      return list;
    });
    const focusedPanel = () => Array.from(container.querySelectorAll('.track-control-side-panel__track'))
      .findIndex((p) => p.classList.contains('track-control-side-panel__track--focused'));
    // Whichever track is focused, press the arrow that has a track to
    // step to — without the guard that press moved the track focus
    const before = focusedPanel();
    expect(before).toBeGreaterThanOrEqual(0);
    const toward = before === 0 ? 'ArrowDown' : 'ArrowUp';
    fireEvent.keyDown(document.activeElement!, { key: toward });
    // the menu walked (down to the second item, or up wrapping to the last)
    expect(document.activeElement).toBe(toward === 'ArrowDown' ? items[1] : items[items.length - 1]);
    // …and the TRACK focus stayed put
    expect(focusedPanel()).toBe(before);
    fireEvent.keyDown(document.activeElement!, { key: toward });
    expect(focusedPanel()).toBe(before);
    expect(document.activeElement?.getAttribute('role')).toBe('menuitem');
  });

  it('adding a note to a selected (empty) MIDI clip renders it in the grid', async () => {
    // PianoRollPanel.tsx only mounts NoteGrid when a clip is selected
    // (`{clip ? <NoteGrid /> : <div>Select a MIDI clip to edit</div>}`) —
    // EditorLayout's onAddNote "no selected clip, create one at beat 0"
    // branch is therefore dead from this UI (nothing reaches it without a
    // clip already selected, and selecting one is a prerequisite for the
    // grid to exist at all). The real path to a first MIDI clip is: make a
    // time selection on the MIDI track, right-click it, "Create Empty MIDI
    // Clip" (App.tsx's Time Selection Context Menu, ADD_MIDI_CLIP) — then
    // click the clip to select it. Once selected, adding a note exercises
    // onAddNote's "selectedClip" branch (ADD_MIDI_NOTE), not the dead one.
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'MIDI');
    await waitFor(() => expect(trackPanelNames(container)).toContain('MIDI 1'));

    // Drag a time selection on the (single, index-0) MIDI track's empty
    // canvas row. Pointer container identified the same way
    // Canvas.integration.test.tsx's getPointerContainer() does (cursor:text
    // + userSelect:none is the combination unique to Canvas's own
    // pointer-handler div — an ancestor scroll wrapper also has
    // cursor:text alone).
    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });

    // Right-click within the now-finalized time selection opens the Time
    // Selection Context Menu (useCanvasPointerHandlers.ts onContextMenu:
    // requires lastMouseButtonRef===2 + an existing timeSelection).
    fireEvent.mouseDown(pointerContainer, { clientX: 200, clientY: 50, button: 2 });
    fireEvent.contextMenu(pointerContainer, { clientX: 200, clientY: 50 });

    await clickWhenReady(() => menuItem(container, 'Create Empty MIDI Clip'));

    const midiClip = await waitFor(() => {
      const el = container.querySelector('[data-clip-id]');
      if (!el) throw new Error('MIDI clip was not created');
      return el as HTMLElement;
    });
    const midiClipId = Number(midiClip.getAttribute('data-clip-id'));

    // Select it — PianoRollPanel only mounts NoteGrid once a clip is
    // selected (see comment above).
    fireEvent.click(clipHeaderEl(container, midiClipId));

    const grid = await waitFor(() => {
      // NoteGrid's root carries no class/testid — identified (same
      // precedent as the Canvas pointer div above) by its distinguishing
      // inline style: cursor:'crosshair' is NoteGrid's default gridCursor
      // before any drag/hover state.
      const el = Array.from(container.querySelectorAll('div')).find(
        (d) => (d as HTMLElement).style.cursor === 'crosshair',
      );
      if (!el) throw new Error('piano-roll NoteGrid container (style cursor:crosshair) not found');
      return el as HTMLElement;
    });

    expect(container.querySelectorAll('[data-note-id]').length).toBe(0);

    // clientY=0 -> yToPitch(0) = 127 - floor(DEFAULT_SCROLL_Y/16) = a
    // mid-keyboard pitch (DEFAULT_SCROLL_Y=928 in the source) — comfortably
    // inside the valid [0,127] range so the click isn't swallowed.
    fireEvent.mouseDown(grid, { clientX: 50, clientY: 0, button: 0 });
    fireEvent.mouseUp(document);

    await waitFor(() => expect(container.querySelectorAll('[data-note-id]').length).toBe(1));
  });
});

// ---------------------------------------------------------------------------
// Timeline ruler (EditorLayout.tsx ~963-1082)
// Seam: ArrowLeft/ArrowRight playhead nudge (snap currently OFF by
// App.tsx's default — characterized as observed, not the snapped branch),
// and the async click-to-play path gated behind
// clickRulerToStartPlayback (default false; enabled here via the ruler's
// own right-click context menu, the only real UI path to it).
// DOM evidence: `.playhead-cursor` (rendered inside the ruler region)
// style.left, which is `12 + position*pixelsPerSecond - scrollX` — pure
// CSS, no canvas-paint non-goal collision. Audio-spy calls are secondary
// corroboration for the click-to-play half only, per the task brief.
// ---------------------------------------------------------------------------

describe('Timeline ruler', () => {
  it('ArrowRight/ArrowLeft nudge the playhead; Shift accelerates the step (snap off, the current default)', async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    const { container } = rendered;

    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    expect(ruler).toBeTruthy();
    const playhead = () => ruler.querySelector('.playhead-cursor') as HTMLElement;
    // Floating-point 0.1-per-step arithmetic (SET_PLAYHEAD_POSITION stores
    // raw floats) lands style.left a fraction of a px off an exact integer
    // (e.g. "122.00000000000001px") — parse + toBeCloseTo instead of an
    // exact string match.
    const leftPx = () => parseFloat(playhead().style.left);

    act(() => {
      ruler.focus();
    });
    expect(leftPx()).toBeCloseTo(12); // position 0

    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    expect(leftPx()).toBeCloseTo(22); // 0 -> 0.1s * 100px/s + 12

    fireEvent.keyDown(ruler, { key: 'ArrowRight', shiftKey: true });
    expect(leftPx()).toBeCloseTo(122); // 0.1 -> 1.1s (Shift step = 1s)

    fireEvent.keyDown(ruler, { key: 'ArrowLeft' });
    expect(leftPx()).toBeCloseTo(112); // 1.1 -> 1.0s
  });

  it('click-to-play (enabled via the ruler context menu) moves the playhead and drives the audio stub', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;

    // clickRulerToStartPlayback defaults to false (App.tsx) — the ruler's
    // own right-click context menu is the only real UI path to flip it.
    fireEvent.contextMenu(ruler, { clientX: 10, clientY: 10 });
    await clickWhenReady(() => menuItem(container, 'Click ruler to start playback'));

    fireEvent.click(ruler, { clientX: 112, clientY: 20 });

    // Primary: playhead moves to (112-12)/100 = 1.0s -> 112px.
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('112px');
    });

    // Secondary corroboration: the audio stub was driven at the same time.
    expect(audioSpies.loadClips).toHaveBeenCalled();
    expect(audioSpies.play).toHaveBeenCalledWith(1);
  });
});

// ---------------------------------------------------------------------------
// Selection playback (usePlaybackControls.handlePlay + AudioPlaybackManager
// end bound). Seam: with an active time selection, transport play must play
// ONLY the selected range — play(selStart, selEnd) — not from the playhead
// to the end of the project.
// ---------------------------------------------------------------------------

describe('Selection playback', () => {
  it('transport play with an active time selection plays only the selected range', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    // Drag a time selection on the track's canvas row (same pointer-container
    // identification and rect stub as the MIDI-clip creation test above).
    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });

    // Transport play — must be bounded to the selection, not open-ended.
    audioSpies.play.mockClear();
    const playButton = container.querySelector('button[aria-label="Play"]') as HTMLElement;
    fireEvent.click(playButton);

    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const call = audioSpies.play.mock.calls.at(-1) as [number, number];
    const [start, end] = call;
    // Selection spans the dragged pixel range at 100 px/s with the canvas's
    // content offset; the exact times matter less than that BOTH bounds are
    // passed and match each other's span (2 s for a 200 px drag).
    expect(typeof end).toBe('number');
    expect(end - start).toBeCloseTo(2, 5);
    expect(start).toBeGreaterThanOrEqual(0);
  });

  it('a plain canvas click clears the selection wherever it lands (2026-10-07) and moves the playhead; Escape clears too', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    // Drag a selection (100 → 300 px), then wait out the 50 ms
    // wasDragging click-suppression window before the plain click.
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });
    await new Promise((r) => setTimeout(r, 60));

    // The selection is there: transport play is bounded to the 2 s range.
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const boundedCall = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect(boundedCall[1] - boundedCall[0]).toBeCloseTo(2, 5);
    fireEvent.keyDown(document.body, { key: ' ' }); // stop

    // Plain click INSIDE the selection: playhead moves, and the selection
    // goes (it used to survive a click inside its rows).
    fireEvent.mouseDown(pointerContainer, { clientX: 250, clientY: 50, button: 0 });
    fireEvent.mouseUp(document, { clientX: 250, clientY: 50 });
    fireEvent.click(pointerContainer, { clientX: 250, clientY: 50, detail: 1 });

    // Playhead followed the click (ruler cursor: 12px offset + t*100).
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('250px');
    });

    // Selection gone: play is open-ended from the playhead.
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const insideClearedCall = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(insideClearedCall[1]).toBeUndefined();
    fireEvent.keyDown(document.body, { key: ' ' }); // stop

    // Clicking empty space BELOW all tracks clears as well — play stays
    // open-ended.
    fireEvent.mouseDown(pointerContainer, { clientX: 500, clientY: 1500, button: 0 });
    fireEvent.mouseUp(document, { clientX: 500, clientY: 1500 });
    fireEvent.click(pointerContainer, { clientX: 500, clientY: 1500 });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const belowClearedCall = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(belowClearedCall[1]).toBeUndefined();

    // Re-select, then Escape clears too.
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const clearedCall = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(clearedCall[1]).toBeUndefined();
  });

  it('Shift+Space plays through — same start, selection end bound ignored', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });

    // Plain Space first: bounded selection playback (both args).
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const boundedCall = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect(boundedCall[1] - boundedCall[0]).toBeCloseTo(2, 5);

    // Pause (the mock's getIsPlaying stays false, so Space plays again),
    // then Shift+Space: same start point, NO end bound.
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ', shiftKey: true });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const playThroughCall = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(playThroughCall[0]).toBeCloseTo(boundedCall[0], 5);
    expect(playThroughCall[1]).toBeUndefined();
  });

  it('moving the playhead OUT of the selection unbinds playback from it', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });

    // Finalize parked the playhead on the selection start; nudge it LEFT out
    // of the selection via the ruler's keyboard interaction (0.1 s step).
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => {
      ruler.focus();
    });
    fireEvent.keyDown(ruler, { key: 'ArrowLeft' });

    audioSpies.play.mockClear();
    const playButton = container.querySelector('button[aria-label="Play"]') as HTMLElement;
    fireEvent.click(playButton);

    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const call = audioSpies.play.mock.calls.at(-1) as unknown[];
    // Open-ended play from the (moved) playhead — no selection end bound.
    expect(call[1]).toBeUndefined();
  });

  it('X stops and SETS the cursor where playback stopped (no return to marker)', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    // Park the playhead at 0.3 s, start playback with X (plays like Space)
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => {
      ruler.focus();
    });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'x' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());

    // Transport advances to 5 s
    const positionCb = audioSpies.setPositionUpdateCallback.mock.calls.at(-1)![0] as (p: number) => void;
    act(() => {
      positionCb(5);
    });
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('512px');
    });

    // X again: stops, playhead STAYS at 5 s (Space would return to 0.3 s),
    // and the start marker retires.
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: 'x' });
    await waitFor(() => {
      expect(container.querySelector('[data-testid="playback-start-indicator"]')).toBeNull();
    });
    expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('512px');
    audioSpies.getIsPlaying.mockReturnValue(false);
  });

  it('W plays the selection from anywhere: snaps the playhead to its start, bounded', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });

    // Move the playhead OUT of the selection — Space would now be unbound,
    // but W snaps back to the selection and plays it bounded.
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => {
      ruler.focus();
    });
    fireEvent.keyDown(ruler, { key: 'ArrowLeft' });

    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'w' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const call = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect(call[1] - call[0]).toBeCloseTo(2, 5);
    // Playhead snapped to the selection start (12px offset + start × 100)
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left)
        .toBe(`${12 + call[0] * 100}px`);
    });

    // Shift+W: same start, no end bound.
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'W', shiftKey: true });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const throughCall = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(throughCall[0]).toBeCloseTo(call[0], 5);
    expect(throughCall[1]).toBeUndefined();

    // Without a selection, W does nothing.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'w' });
    await new Promise((r) => setTimeout(r, 50));
    expect(audioSpies.play).not.toHaveBeenCalled();
  });

  it('B plays between the mouse pointer position and the cursor (AU3 Play to Selection)', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });

    // Park the cursor at 0.3 s via the ruler (3 × 0.1 s nudges)
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => { ruler.focus(); });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });

    // Hover the pointer at t = 3 s (x = 12 offset + 300), right of the
    // cursor → B plays FROM the cursor to the pointer.
    fireEvent.mouseMove(pointerContainer, { clientX: 312, clientY: 50 });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'b' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    let call = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect(call[0]).toBeCloseTo(0.3, 5);
    expect(call[1]).toBeCloseTo(3, 5);
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: 'b' }); // toggle off
    audioSpies.getIsPlaying.mockReturnValue(false);
    // Playhead returned to the cursor (12px offset + 0.3 s × 100)
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('42px');
    });

    // Pointer LEFT of the cursor (t = 0.1 s) → plays up to the cursor.
    fireEvent.mouseMove(pointerContainer, { clientX: 22, clientY: 50 });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'b' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    call = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect(call[0]).toBeCloseTo(0.1, 5);
    expect(call[1]).toBeCloseTo(0.3, 5);
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: 'b' });
    audioSpies.getIsPlaying.mockReturnValue(false);

    // Pointer off the canvas → B does nothing.
    fireEvent.mouseLeave(pointerContainer);
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'b' });
    await new Promise((r) => setTimeout(r, 50));
    expect(audioSpies.play).not.toHaveBeenCalled();
  });

  it('Cmd+Shift+F fits all track heights to the canvas viewport (View > Fit tracks to height)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    // jsdom has no layout — give the canvas viewport a measurable height.
    const scrollEl = container.querySelector('.canvas-scroll-container') as HTMLElement;
    Object.defineProperty(scrollEl, 'clientHeight', { value: 500, configurable: true });

    fireEvent.keyDown(document.body, { key: 'F', metaKey: true, shiftKey: true });

    // (500 - TOP_GAP 2 - 2 × TRACK_GAP 2) / 2 = 247, applied to BOTH the
    // header panels (via ResizablePanel's external-height sync) uniformly.
    await waitFor(() => {
      const panels = container.querySelectorAll('.track-control-side-panel__track');
      expect(panels.length).toBe(2);
      expect((panels[0] as HTMLElement).style.height).toBe('247px');
      expect((panels[1] as HTMLElement).style.height).toBe('247px');
    });
  });

  it('Cmd+Option+wheel on a selected header resizes that track alone (the wheel ignores the selection, 2026-10-08); Cmd+Shift+X/C expand and collapse all', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    // Select BOTH tracks: focus panel 0, Shift+ArrowDown extends the range.
    const panel0 = container.querySelectorAll('[aria-label*="track controls"]')[0] as HTMLElement;
    act(() => { panel0.focus(); });
    fireEvent.keyDown(panel0, { key: 'ArrowDown', shiftKey: true });

    // Cmd+scroll on track 1's header (part of the selection) → track 1
    // alone takes the new height (114 + capped 24px step = 138); the
    // selection rule belongs to the DRAG
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    fireEvent.wheel(panels()[1], { deltaY: -50, metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('138px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    // Collapse all → 44px minimum everywhere.
    fireEvent.keyDown(document.body, { key: 'C', metaKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('44px');
      expect((panels()[1] as HTMLElement).style.height).toBe('44px');
    });

    // Expand all → each track back to the height collapse took away
    // (2026-10-22, "collapse remembers, expand restores"): track 1 to its
    // 138, track 0 to the default.
    fireEvent.keyDown(document.body, { key: 'X', metaKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('114px');
      expect((panels()[1] as HTMLElement).style.height).toBe('138px');
    });
  });

  it('Option+Cmd+F BLOWS THE TRACK UP: it takes the viewport, the others drop to the 44 floor; with Shift every track fits (2026-11-12)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    const scrollEl = container.querySelector('.canvas-scroll-container') as HTMLElement;
    Object.defineProperty(scrollEl, 'clientHeight', { value: 500, configurable: true });
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    const panel1 = container.querySelectorAll('[aria-label*="track controls"]')[1] as HTMLElement;
    act(() => { panel1.focus(); });

    // THE BLOW-UP (2026-11-12): the other track drops to the 44 floor
    // and the pressed track takes what the floors leave:
    // 500 - TOP_GAP 2 - (44 + TRACK_GAP 2) - its own TRACK_GAP 2 = 450
    fireEvent.keyDown(document.body, { key: 'ƒ', code: 'KeyF', metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('450px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('44px');

    // The floors are ORDINARY COLLAPSES (through the memory): Expand all
    // restores the floored track to 114; the big track, open, stays
    fireEvent.keyDown(document.body, { key: 'X', code: 'KeyX', metaKey: true, shiftKey: true });
    await waitFor(() => expect((panels()[0] as HTMLElement).style.height).toBe('114px'));
    expect((panels()[1] as HTMLElement).style.height).toBe('450px');

    // Shift: all, 247 each as ⌘⇧F gives
    fireEvent.keyDown(document.body, { key: 'F', code: 'KeyF', metaKey: true, altKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('247px');
      expect((panels()[1] as HTMLElement).style.height).toBe('247px');
    });
  });

  it('a second press on the blown-up track is a NO-OP; another track takes a HANDOVER; Expand is the way back (2026-11-12)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    for (const name of ['Mono 1', 'Mono 2', 'Mono 3']) {
      await addTrackType(container, 'Mono');
      await waitFor(() => expect(trackPanelNames(container)).toContain(name));
    }

    const scrollEl = container.querySelector('.canvas-scroll-container') as HTMLElement;
    Object.defineProperty(scrollEl, 'clientHeight', { value: 500, configurable: true });
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    const headers = () => container.querySelectorAll('[aria-label*="track controls"]');

    // Blow track 2 up: the others floor to 44 and it takes the rest —
    // 500 - 2 - 2×(44+2) - 2 = 404
    act(() => { (headers()[2] as HTMLElement).focus(); });
    fireEvent.keyDown(document.body, { key: 'ƒ', code: 'KeyF', metaKey: true, altKey: true });
    await waitFor(() => expect((panels()[2] as HTMLElement).style.height).toBe('404px'));
    expect((panels()[0] as HTMLElement).style.height).toBe('44px');
    expect((panels()[1] as HTMLElement).style.height).toBe('44px');

    // A SECOND PRESS DOES NOTHING ("pressing it again shouldn't do
    // anything right?!") — idempotent while its scene stands
    fireEvent.keyDown(document.body, { key: 'ƒ', code: 'KeyF', metaKey: true, altKey: true });
    await new Promise((r) => setTimeout(r, 50));
    expect((panels()[2] as HTMLElement).style.height).toBe('404px');
    expect((panels()[0] as HTMLElement).style.height).toBe('44px');
    expect((panels()[1] as HTMLElement).style.height).toBe('44px');

    // HANDOVER: pressing on track 1 gives IT the big lane; track 2
    // floors, remembering its ORIGINAL 114, not the blown-up 404
    act(() => { (headers()[1] as HTMLElement).focus(); });
    fireEvent.keyDown(document.body, { key: 'ƒ', code: 'KeyF', metaKey: true, altKey: true });
    await waitFor(() => expect((panels()[1] as HTMLElement).style.height).toBe('404px'));
    expect((panels()[0] as HTMLElement).style.height).toBe('44px');
    expect((panels()[2] as HTMLElement).style.height).toBe('44px');

    // THE WAY BACK IS EXPAND (the floors are ordinary collapses):
    // ⌘⇧X restores the floored tracks to 114 — track 2 to its original,
    // 404 never leaked into the memory — and the big track, open, stays
    fireEvent.keyDown(document.body, { key: 'X', code: 'KeyX', metaKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('114px');
      expect((panels()[2] as HTMLElement).style.height).toBe('114px');
    });
    expect((panels()[1] as HTMLElement).style.height).toBe('404px');
  });

  it('a right-click on empty canvas with no time selection opens the canvas menu: Paste (dimmed with nothing to paste) and Add track (2026-10-22)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });
    fireEvent.mouseDown(pointerContainer, { clientX: 200, clientY: 50, button: 2 });
    fireEvent.contextMenu(pointerContainer, { clientX: 200, clientY: 50 });
    const items = () => [...document.querySelectorAll('[data-canvas-menu] [role="menuitem"]')];
    await waitFor(() => expect(items().map((i) => i.textContent?.trim().replace(/▸$/, ''))).toEqual(['Paste', 'Add track']));
    const paste = items()[0];
    expect(paste.getAttribute('aria-disabled') === 'true' || /disabled/.test(paste.className)).toBe(true);

    fireEvent.click(items()[1]);
    await waitFor(() => expect(items().map((i) => i.textContent?.trim())).toContain('Stereo'));
    fireEvent.click(items().find((i) => i.textContent?.trim() === 'Stereo')!);
    await waitFor(() => expect(trackPanelNames(container)).toContain('Stereo 1'));
    expect(document.querySelector('[data-canvas-menu]')).toBeNull();
  });

  it('a right-click on the side panel\'s blank area offers the all-tracks height actions (2026-10-22, the design brief)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');

    const list = container.querySelector('.track-control-side-panel__list')!;
    fireEvent.contextMenu(list, { clientX: 40, clientY: 400 });
    const items = () => [...document.querySelectorAll('[data-track-panel-menu] [role="menuitem"]')];
    const labels = () => items().map((i) => i.querySelector('.context-menu-item-label')?.textContent?.trim());
    await waitFor(() => expect(labels()).toEqual(['Add track', 'Collapse all tracks', 'Expand collapsed tracks', 'Fit tracks to height', 'Reset all track heights']));
    // The all-tracks keys; Expand wears ⇧G once nothing is open (the test host's OS is Windows)
    expect(items().map((i) => i.querySelector('.context-menu-item-shortcut')?.textContent ?? '')).toEqual(['', 'Shift+G', 'Ctrl+Shift+X', 'Shift+H', 'Shift+N']);
    // Add a track from here: the parent opens on a click, the types are the flyout's
    fireEvent.click(items()[0]);
    await waitFor(() => expect(labels().slice(1, 5)).toEqual(['Mono', 'Stereo', 'Label', 'MIDI']));
    fireEvent.click(items().find((i) => i.textContent?.trim() === 'Stereo')!);
    await waitFor(() => expect(trackPanelNames(container)).toContain('Stereo 1'));
    expect(document.querySelector('[data-track-panel-menu]')).toBeNull();

    fireEvent.contextMenu(list, { clientX: 40, clientY: 400 });
    await waitFor(() => expect(labels()).toHaveLength(5));
    fireEvent.click(items().find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Collapse all tracks')!);
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('44px');
      expect((panels()[1] as HTMLElement).style.height).toBe('44px');
    });
    expect(document.querySelector('[data-track-panel-menu]')).toBeNull(); // the menu closed

    fireEvent.contextMenu(list, { clientX: 40, clientY: 400 });
    await waitFor(() => expect(labels()).toHaveLength(5));
    fireEvent.click(items().find((i) => i.querySelector('.context-menu-item-label')?.textContent === 'Expand collapsed tracks')!);
    await waitFor(() => expect((panels()[1] as HTMLElement).style.height).toBe('114px'));
  });

  it('the track\'s own menu collapses, expands and fits THAT track alone (2026-10-22, the design brief\'s local control)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    const scrollEl = container.querySelector('.canvas-scroll-container') as HTMLElement;
    Object.defineProperty(scrollEl, 'clientHeight', { value: 500, configurable: true });

    // "Track height ▸" is a parent, as Track color is; a click opens it
    const heightItem = (label: string) => {
      fireEvent.click(trackMenuButton(container, 1));
      const parent = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent?.trim().startsWith('Track height'))!;
      fireEvent.click(parent);
      fireEvent.click(menuItem(container, label));
    };
    heightItem('Collapse');
    await waitFor(() => expect((panels()[1] as HTMLElement).style.height).toBe('44px'));
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    heightItem('Expand');
    await waitFor(() => expect((panels()[1] as HTMLElement).style.height).toBe('114px'));

    // Fit is the BLOW-UP (2026-11-12): the other row drops to the 44
    // floor and this track takes the rest — 500 - 2 - 46 - 2 = 450
    heightItem('Fit to height');
    await waitFor(() => expect((panels()[1] as HTMLElement).style.height).toBe('450px'));
    expect((panels()[0] as HTMLElement).style.height).toBe('44px');
  });

  it('the track menu\'s height items act on EVERY SELECTED track when opened from one of them, and on that row alone otherwise (2026-11-11)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    for (const n of [1, 2, 3]) {
      await addTrackType(container, 'Mono');
      await waitFor(() => expect(trackPanelNames(container)).toContain(`Mono ${n}`));
    }
    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    const heads = () => container.querySelectorAll<HTMLElement>('[aria-label*="track controls"]');
    const height = (i: number) => (panels()[i] as HTMLElement).style.height;
    const heightItem = (row: number, label: string) => {
      fireEvent.click(trackMenuButton(container, row));
      const parent = Array.from(document.querySelectorAll('[role="menuitem"]')).find((el) => el.textContent?.trim().startsWith('Track height'))!;
      fireEvent.click(parent);
      fireEvent.click(menuItem(container, label));
    };

    // Select tracks 0 and 1 (click, then Cmd+click)
    fireEvent.click(heads()[0]);
    fireEvent.click(heads()[1], { metaKey: true });

    // From a selected row: both selected tracks collapse, track 2 does not
    heightItem(1, 'Collapse');
    await waitFor(() => {
      expect(height(0)).toBe('44px');
      expect(height(1)).toBe('44px');
    });
    expect(height(2)).toBe('114px');

    // From a row OUTSIDE the selection: that row alone
    heightItem(2, 'Collapse');
    await waitFor(() => expect(height(2)).toBe('44px'));
    heightItem(2, 'Reset height');
    await waitFor(() => expect(height(2)).toBe('114px'));
    expect(height(0)).toBe('44px');
    expect(height(1)).toBe('44px');

    // Expand from the other selected row brings both back
    heightItem(0, 'Expand');
    await waitFor(() => {
      expect(height(0)).toBe('114px');
      expect(height(1)).toBe('114px');
    });
  }, 40000); // three added tracks: near the default 20s under load

  it('Option+Cmd+C collapses the SELECTED tracks and Option+Cmd+X expands them, the others untouched (2026-10-08)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    // Focus (and so select) track 1 only
    const panel1 = container.querySelectorAll('[aria-label*="track controls"]')[1] as HTMLElement;
    act(() => { panel1.focus(); });

    // Matched on e.code: Option+C types "ç" on macOS
    fireEvent.keyDown(document.body, { key: 'ç', code: 'KeyC', metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('44px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    fireEvent.keyDown(document.body, { key: '≈', code: 'KeyX', metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('114px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    // With SHIFT the same family is "every track" (and ⌘⇧C stays as
    // Audacity 3's chord for it)
    fireEvent.keyDown(document.body, { key: 'Ç', code: 'KeyC', metaKey: true, altKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('44px');
      expect((panels()[1] as HTMLElement).style.height).toBe('44px');
    });
    fireEvent.keyDown(document.body, { key: '˛', code: 'KeyX', metaKey: true, altKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[0] as HTMLElement).style.height).toBe('114px');
      expect((panels()[1] as HTMLElement).style.height).toBe('114px');
    });
  });

  it('G toggles collapse, N resets, on the track you are on; Shift is every track; a held G does not flip (2026-12-01)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));
    const heights = () => Array.from(container.querySelectorAll<HTMLElement>('.track-control-side-panel__track')).map((p) => p.style.height);
    const panel1 = container.querySelectorAll('[aria-label*="track controls"]')[1] as HTMLElement;
    act(() => { panel1.focus(); });
    const press = (letter: string, over = {}) => fireEvent.keyDown(document.body, { key: letter, code: `Key${letter.toUpperCase()}`, ...over });

    press('g');
    await waitFor(() => expect(heights()).toEqual(['114px', '44px']));
    press('g', { repeat: true });
    press('g', { repeat: true });
    press('g', { repeat: true });
    expect(heights()).toEqual(['114px', '44px']);
    // One open, one collapsed: Shift+G collapses the rest, then opens them all
    press('G', { shiftKey: true });
    await waitFor(() => expect(heights()).toEqual(['44px', '44px']));
    press('G', { shiftKey: true });
    await waitFor(() => expect(heights()).toEqual(['114px', '114px']));

    press('g');
    await waitFor(() => expect(heights()).toEqual(['114px', '44px']));
    press('n');
    await waitFor(() => expect(heights()).toEqual(['114px', '114px']));
    press('G', { shiftKey: true });
    await waitFor(() => expect(heights()).toEqual(['44px', '44px']));
    press('N', { shiftKey: true });
    await waitFor(() => expect(heights()).toEqual(['114px', '114px']));

    // A volume slider that was clicked has the focus and no use for a letter; a text field keeps it
    const slider = panel1.querySelector('input[type="range"]') as HTMLInputElement;
    fireEvent.keyDown(slider, { key: 'g', code: 'KeyG' });
    await waitFor(() => expect(heights()).toContain('44px'));
    press('N', { shiftKey: true }); // (the slider is gone from a collapsed track)
    await waitFor(() => expect(heights()).toEqual(['114px', '114px']));
    const text = document.createElement('input');
    document.body.appendChild(text);
    fireEvent.keyDown(text, { key: 'g', code: 'KeyG' });
    expect(heights()).toEqual(['114px', '114px']);
    text.remove();

    // ⌘G is Group clips, not this
    press('g', { metaKey: true });
    expect(heights()).toEqual(['114px', '114px']);
  });

  it('Option+Cmd+Down/Up steps the focused track taller/shorter by 24px (Down = taller, the bottom edge moving down); with Shift every track (2026-10-08)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    const panels = () => container.querySelectorAll('.track-control-side-panel__track');
    // Focus track 1
    const panel1 = container.querySelectorAll('[aria-label*="track controls"]')[1] as HTMLElement;
    act(() => { panel1.focus(); });

    fireEvent.keyDown(document.body, { key: 'ArrowDown', metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('138px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    fireEvent.keyDown(document.body, { key: 'ArrowUp', metaKey: true, altKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('114px');
      expect((panels()[0] as HTMLElement).style.height).toBe('90px');
    });
  });

  it('Cmd+Option+wheel on one header resizes THAT track; Cmd+Shift+wheel resizes ALL together by the same step (2026-10-08)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 2'));

    const panels = () => container.querySelectorAll('.track-control-side-panel__track');

    // Cmd+scroll on track 1's header only: track 1 alone
    fireEvent.wheel(panels()[1], { deltaY: -50, metaKey: true, altKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('138px');
    });
    expect((panels()[0] as HTMLElement).style.height).toBe('114px');

    // Cmd+SHIFT+scroll on track 1: every track, by the same +24 — so
    // the two keep their 24px difference ("all tracks get bigger
    // together", and "cmd + shift + scroll do all of them")
    fireEvent.wheel(panels()[1], { deltaY: -50, metaKey: true, shiftKey: true });
    await waitFor(() => {
      expect((panels()[1] as HTMLElement).style.height).toBe('162px');
      expect((panels()[0] as HTMLElement).style.height).toBe('138px');
    });
  });

  it('label track: Add new -> Label, then Add label renders build-palette chrome', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Label');
    await waitFor(() => expect(trackPanelNames(container).join()).toMatch(/Label/));

    const addLabel = Array.from(container.querySelectorAll('button')).find(
      (b) => b.textContent?.trim() === 'Add label',
    );
    expect(addLabel).toBeTruthy();
    fireEvent.click(addLabel!);

    const ear = await waitFor(() => {
      const el = container.querySelector('[data-label-ear] path');
      if (!el) throw new Error('no label ear yet');
      return el;
    });
    // The build's clip_color_1 (labelColors.ts) — proves the real-palette
    // wiring end-to-end through track creation and label rendering.
    expect(ear.getAttribute('fill')).toBe('#66A3FF');
  });

  it('play marks the start position; toggling playback off returns the playhead to it', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    // Park the playhead at 0.3 s via the ruler (3 × 0.1 s nudges)
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => {
      ruler.focus();
    });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });

    // Space: playback starts, the ghost start marker appears at 0.3 s
    fireEvent.keyDown(document.body, { key: ' ' });
    const marker = await waitFor(() => {
      const el = container.querySelector('[data-testid="playback-start-indicator"]');
      if (!el) throw new Error('marker not rendered');
      return el as HTMLElement;
    });
    // CLIP_CONTENT_OFFSET (12) + 0.3 s × 100 px/s = 42px
    expect(marker.style.left).toBe('42px');

    // Simulate the transport advancing: drive the position callback the
    // app registered on the (mocked) audio manager.
    const positionCb = audioSpies.setPositionUpdateCallback.mock.calls.at(-1)![0] as (p: number) => void;
    act(() => {
      positionCb(5);
    });
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('512px');
    });

    // Space again: the mock must report "playing" so handlePlay takes the
    // pause branch — playhead returns to the marked 0.3 s, marker retires.
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('42px');
    });
    expect(container.querySelector('[data-testid="playback-start-indicator"]')).toBeNull();
    audioSpies.getIsPlaying.mockReturnValue(false);
  });

  it('P plays, and while playing PAUSES with the cursor left where playback paused — unlike Space (2026-10-13)', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    act(() => { ruler.focus(); });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    fireEvent.keyDown(ruler, { key: 'ArrowRight' });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: 'p' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const positionCb = audioSpies.setPositionUpdateCallback.mock.calls.at(-1)![0] as (p: number) => void;
    act(() => { positionCb(5); });
    await waitFor(() => {
      expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('512px');
    });
    // P again while "playing": the pause branch, and the playhead STAYS at 5 s
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: 'p' });
    await waitFor(() => expect(container.querySelector('[data-testid="playback-start-indicator"]')).toBeNull());
    expect((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left).toBe('512px');
    audioSpies.getIsPlaying.mockReturnValue(false);
  });

  it('M opens the mixer drawer and M again closes it (2026-10-13)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    expect(container.querySelector('.panel-header')).toBeNull();
    fireEvent.keyDown(document.body, { key: 'm' });
    const panelHeader = await waitFor(() => {
      const el = container.querySelector('.panel-header');
      if (!el) throw new Error('drawer did not open');
      return el as HTMLElement;
    });
    expect([...panelHeader.querySelectorAll('.panel-header__tab-label')].map((el) => el.textContent)).toContain('Mixer');
    fireEvent.keyDown(document.body, { key: 'm' });
    await waitFor(() => expect(container.querySelector('.panel-header')).toBeNull());
  });

  it('while playing, ← / → seek a second and Shift fifteen — Audacity 3\'s arrows; stopped, they nudge the playhead (2026-11-05)', async () => {
    const rendered = renderApp();
    const { container, getByText, audioSpies } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // Stopped: the arrow is the playhead nudge, and the engine is not seeked
    audioSpies.seek.mockClear();
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(audioSpies.seek).not.toHaveBeenCalled();
    // Playing, 3 s in (the generated project is about 6 s long)
    audioSpies.getIsPlaying.mockReturnValue(true);
    audioSpies.getCurrentPosition.mockReturnValue(3);
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(audioSpies.seek).toHaveBeenLastCalledWith(4);
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft' });
    expect(audioSpies.seek).toHaveBeenLastCalledWith(2);
    // Shift: the long seek, held at the project's start and at its end
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft', shiftKey: true });
    expect(audioSpies.seek).toHaveBeenLastCalledWith(0);
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', shiftKey: true });
    const heldAt = audioSpies.seek.mock.calls.at(-1)![0] as number;
    expect(heldAt).toBeGreaterThan(4);
    expect(heldAt).toBeLessThan(18);
    // Comma / period are the same pair
    fireEvent.keyDown(document.body, { key: ',', code: 'Comma' });
    expect(audioSpies.seek).toHaveBeenLastCalledWith(2);
    // From a focused clip too: the seek comes before the clip's own arrows
    const clip = container.querySelector('[data-clip-id]') as HTMLElement;
    act(() => { clip.focus(); });
    fireEvent.keyDown(clip, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(audioSpies.seek).toHaveBeenLastCalledWith(4);
    // A Cmd chord is not a seek, and a text field keeps its arrows
    const calls = audioSpies.seek.mock.calls.length;
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', metaKey: true });
    const field = document.createElement('input');
    field.type = 'text';
    container.appendChild(field);
    fireEvent.keyDown(field, { key: 'ArrowRight', code: 'ArrowRight' });
    field.remove();
    expect(audioSpies.seek.mock.calls.length).toBe(calls);
    audioSpies.getIsPlaying.mockReturnValue(false);
    audioSpies.getCurrentPosition.mockReset();
  });

  it('the status bar\'s first slot follows the transport: Stopped, Playing, Stopped (2026-11-05)', async () => {
    const rendered = renderApp();
    const { container, getByText, audioSpies } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const status = () => container.querySelector('.selection-toolbar__status-text')?.textContent;
    expect(status()).toBe('Stopped');
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    await waitFor(() => expect(status()).toBe('Playing'));
    // (the engine is the source of truth for the toggle: the mock says it is running)
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(status()).toBe('Stopped'));
    audioSpies.getIsPlaying.mockReturnValue(false);
  });

  it('the status bar says a speed that is on ONCE, in the cue; the info line keeps to the pointer (2026-11-05)', async () => {
    const rendered = renderApp();
    const { container, getByText, audioSpies } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const cue = () => container.querySelector('.selection-toolbar__status-text')?.textContent;
    const info = () => container.querySelector('.selection-toolbar__instruction-text')?.textContent;
    expect(cue()).toBe('Stopped');
    expect(info()).toBe('Click and drag to select audio');
    // A speed key: the cue takes the speed, and the info line does not repeat it
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    await waitFor(() => expect(cue()).toBe('Stopped · 200%'));
    expect(info()).toBe('Click and drag to select audio');
    // Playing at speed
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    await waitFor(() => expect(cue()).toBe('Playing at 200%'));
    expect(info()).toBe('Click and drag to select audio');
    audioSpies.getIsPlaying.mockReturnValue(true);
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(cue()).toBe('Stopped · 200%'));
    audioSpies.getIsPlaying.mockReturnValue(false);
    // Hovering the Play-at-Speed control names it and its keys, not its value
    const control = container.querySelector('[data-varispeed]') as HTMLElement;
    fireEvent.mouseOver(control);
    expect(info()).toBe('Playback speed (− / =)');
    fireEvent.mouseOver(document.body);
    expect(info()).toBe('Click and drag to select audio');
    // Hidden from the toolbars (View › Edit toolbars…, its checkbox), the
    // cue still carries the speed
    const view = Array.from(container.querySelectorAll<HTMLElement>('.application-header__menu-item')).find((e) => e.textContent?.trim() === 'View')!;
    fireEvent.click(view);
    fireEvent.click(await waitFor(() => getByText('Edit toolbars as list...')));
    const builder = await waitFor(() => {
      const b = document.body.querySelector<HTMLElement>('[data-toolbar-builder]');
      if (!b) throw new Error('not yet');
      return b;
    });
    fireEvent.click(builder.querySelector('[data-builder-node="b:main"]')!);
    fireEvent.keyDown(builder.querySelector('[role="tree"]')!, { key: 'ArrowRight' });
    const box = await waitFor(() => {
      const el = builder.querySelector<HTMLElement>('[data-builder-node="t:varispeed"] [role="checkbox"], [data-builder-node="t:varispeed"] input[type="checkbox"]');
      if (!el) throw new Error('not yet');
      return el;
    });
    fireEvent.click(box);
    await waitFor(() => expect(container.querySelector('[data-varispeed-display]')).toBeNull());
    fireEvent.click(within(builder.closest('.dialog') as HTMLElement).getByText('OK'));
    await waitFor(() => expect(document.body.querySelector('[data-toolbar-builder]')).toBeNull());
    expect(cue()).toBe('Stopped · 200%');
    // 100% is off: the cue is bare again
    fireEvent.keyDown(document.body, { key: '0', code: 'Digit0' });
    await waitFor(() => expect(cue()).toBe('Stopped'));
  });

  it('the status bar\'s info line names what the pointer is over, and its cue reads Seeking while a seek key is held (2026-11-05)', async () => {
    const rendered = renderApp();
    const { container, getByText, audioSpies } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const cue = () => container.querySelector('.selection-toolbar__status-text')?.textContent;
    const info = () => container.querySelector('.selection-toolbar__instruction-text')?.textContent;
    const over = (el: Element | null) => { fireEvent.mouseOver(el as Element); return info(); };
    // A transport button: its name and shortcut (the test profile's OS decides the glyphs)
    expect(over(container.querySelector('.transport-toolbar [aria-label="Play"]'))).toBe('Play (Space)');
    expect(over(container.querySelector('.transport-toolbar [aria-label="Stop"]'))).toBe('Stop');
    expect(over(container.querySelector('.transport-toolbar [aria-label="Record"]'))).toBe('Record (R)');
    // A track header: its controls, and a slider's value
    const panel = container.querySelector('.track-control-panel') as HTMLElement;
    expect(over(panel.querySelector('[aria-label="Mute"]'))).toMatch(/^Mute \(/);
    expect(over(panel.querySelector('[data-tcp-slot="volume"] input'))).toMatch(/^Volume: \d+%$/);
    expect(over(panel.querySelector('[data-tcp-slot="pan"] [role="slider"]'))).toBe('Pan: Centre');
    expect(over(panel)).toMatch(/Click to select or deselect track\.$/);
    // A clip's header and its menu button
    expect(over(container.querySelector('.clip-header__menu-button'))).toBe('Click to open clip context menu.');
    expect(over(container.querySelector('.clip-header'))).toMatch(/^Drag clips to reposition them/);
    // The rulers
    expect(over(container.querySelector('[aria-label="Timeline ruler"]'))).toBe('Right-click for timeline options.');
    // Off everything: the bar's own line
    expect(over(document.body)).toBe('Click and drag to select audio');
    // The window in the background dims the bar; back in front it is plain
    const bar = container.querySelector('.selection-toolbar') as HTMLElement;
    act(() => { window.dispatchEvent(new Event('blur')); });
    expect(bar.getAttribute('data-backgrounded')).toBe('true');
    act(() => { window.dispatchEvent(new Event('focus')); });
    expect(bar.hasAttribute('data-backgrounded')).toBe(false);
    // Seeking: a seek key held while playing
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(cue()).toBe('Playing'));
    audioSpies.getIsPlaying.mockReturnValue(true);
    audioSpies.getCurrentPosition.mockReturnValue(2);
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(cue()).toBe('Seeking');
    fireEvent.keyUp(document.body, { key: 'ArrowRight', code: 'ArrowRight' });
    expect(cue()).toBe('Playing');
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(cue()).toBe('Stopped'));
    audioSpies.getIsPlaying.mockReturnValue(false);
    audioSpies.getCurrentPosition.mockReset();
  });

  it('Option+← / → jump the playhead between clip edges as [ ] do, Option+Shift selects to the edge, and while playing the jump seeks (2026-11-05)', async () => {
    const rendered = renderApp();
    const { container, getByText, audioSpies } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    const leftPx = () => parseFloat((ruler.querySelector('.playhead-cursor') as HTMLElement).style.left);
    const start = leftPx();
    // The bracket's landing is the reference: ] from the start, then back
    fireEvent.keyDown(document.body, { key: ']', code: 'BracketRight' });
    const firstEdge = leftPx();
    expect(firstEdge).toBeGreaterThan(start);
    fireEvent.keyDown(document.body, { key: 'Home', code: 'Home' });
    expect(leftPx()).toBeCloseTo(start);
    // Option+→ lands where ] did — not a 1 s step — and the engine is not seeked
    audioSpies.seek.mockClear();
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    expect(leftPx()).toBeCloseTo(firstEdge);
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    const secondEdge = leftPx();
    expect(secondEdge).toBeGreaterThan(firstEdge);
    fireEvent.keyDown(document.body, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
    expect(leftPx()).toBeCloseTo(firstEdge);
    expect(audioSpies.seek).not.toHaveBeenCalled();
    // From the focused timeline ruler too: the chord bubbles past its own arrows
    act(() => { ruler.focus(); });
    fireEvent.keyDown(ruler, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    expect(leftPx()).toBeCloseTo(secondEdge);
    fireEvent.keyDown(ruler, { key: 'ArrowLeft', code: 'ArrowLeft', altKey: true });
    act(() => { ruler.blur(); });
    // Option+Shift+→ selects from the playhead to the next edge: play is bounded to it
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true, shiftKey: true });
    audioSpies.play.mockClear();
    fireEvent.keyDown(document.body, { key: ' ' });
    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const [from, to] = audioSpies.play.mock.calls.at(-1) as [number, number];
    expect((to - from) * 100).toBeCloseTo(secondEdge - firstEdge, 3);
    fireEvent.keyDown(document.body, { key: ' ' }); // stop
    // While playing the jump is a seek, from where the audio is
    audioSpies.getIsPlaying.mockReturnValue(true);
    audioSpies.getCurrentPosition.mockReturnValue(0);
    audioSpies.seek.mockClear();
    fireEvent.keyDown(document.body, { key: 'ArrowRight', code: 'ArrowRight', altKey: true });
    expect(audioSpies.seek).toHaveBeenCalledTimes(1);
    expect((audioSpies.seek.mock.calls[0][0] as number)).toBeGreaterThan(0);
    audioSpies.getIsPlaying.mockReturnValue(false);
    audioSpies.getCurrentPosition.mockReset();
  });

  it('− / = jump the speed to the next stop, Shift a tenth, and 0 swaps 100% with the last speed (2026-11-05; jumps 2026-11-11)', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);
    // The timecode form (the default) says its value in aria-valuetext
    const readout = () => (container.querySelector('[data-varispeed-timecode]') as HTMLElement).getAttribute('aria-valuetext');
    expect(readout()).toBe('100%');
    // − : 50%, 25%, and there it stays
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus' });
    await waitFor(() => expect(readout()).toBe('50%'));
    expect(audioSpies.setVarispeed).toHaveBeenLastCalledWith(0.5);
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus' });
    await waitFor(() => expect(readout()).toBe('25%'));
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus' });
    expect(readout()).toBe('25%');
    // = : back through 50% and 100% to 200%, 300%, and there it stays
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    await waitFor(() => expect(readout()).toBe('100%'));
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    await waitFor(() => expect(readout()).toBe('200%'));
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    await waitFor(() => expect(readout()).toBe('300%'));
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal' });
    expect(readout()).toBe('300%');
    // 0: back to 100%, and again to the speed it left
    fireEvent.keyDown(document.body, { key: '0', code: 'Digit0' });
    await waitFor(() => expect(readout()).toBe('100%'));
    fireEvent.keyDown(document.body, { key: '0', code: 'Digit0' });
    await waitFor(() => expect(readout()).toBe('300%'));
    fireEvent.keyDown(document.body, { key: '0', code: 'Digit0' });
    await waitFor(() => expect(readout()).toBe('100%'));
    // Shift: the fine step, a tenth — and a jump from between the stops
    fireEvent.keyDown(document.body, { key: '+', code: 'Equal', shiftKey: true });
    await waitFor(() => expect(readout()).toBe('110%'));
    fireEvent.keyDown(document.body, { key: '_', code: 'Minus', shiftKey: true });
    await waitFor(() => expect(readout()).toBe('100%'));
    fireEvent.keyDown(document.body, { key: '+', code: 'Equal', shiftKey: true });
    await waitFor(() => expect(readout()).toBe('110%'));
    fireEvent.keyDown(document.body, { key: '-', code: 'Minus' });
    await waitFor(() => expect(readout()).toBe('100%'));
    // The zoom chord is not a speed key
    fireEvent.keyDown(document.body, { key: '=', code: 'Equal', metaKey: true });
    expect(readout()).toBe('100%');
    // Shift+0 is not the toggle
    fireEvent.keyDown(document.body, { key: ')', code: 'Digit0', shiftKey: true });
    expect(readout()).toBe('100%');
    // A text field keeps its own − = 0
    const field = document.createElement('input');
    field.type = 'text';
    container.appendChild(field);
    fireEvent.keyDown(field, { key: '-', code: 'Minus' });
    expect(readout()).toBe('100%');
    field.remove();
  });

  it('Skip to start / Skip to end move the playhead to 0 and to the project end', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    // Create content with a known end: a MIDI clip spanning a dragged time
    // selection (same flow as the piano-roll test above).
    await addTrackType(container, 'MIDI');
    await waitFor(() => expect(trackPanelNames(container)).toContain('MIDI 1'));
    const pointerContainer = Array.from(container.querySelectorAll('div')).find(
      (d) => (d as HTMLElement).style.cursor === 'text' && (d as HTMLElement).style.userSelect === 'none',
    ) as HTMLElement | undefined;
    if (!pointerContainer) throw new Error('Canvas pointer-handler container not found');
    pointerContainer.getBoundingClientRect = () => ({
      top: 0, left: 0, right: 2000, bottom: 2000, width: 2000, height: 2000, x: 0, y: 0,
      toJSON() { return {}; },
    });
    fireEvent.mouseDown(pointerContainer, { clientX: 100, clientY: 50, button: 0 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 50 });
    fireEvent.mouseDown(pointerContainer, { clientX: 200, clientY: 50, button: 2 });
    fireEvent.contextMenu(pointerContainer, { clientX: 200, clientY: 50 });
    await clickWhenReady(() => menuItem(container, 'Create Empty MIDI Clip'));
    const midiClip = await waitFor(() => {
      const el = container.querySelector('[data-clip-id]');
      if (!el) throw new Error('MIDI clip was not created');
      return el as HTMLElement;
    });
    expect(midiClip).toBeDefined();

    const ruler = container.querySelector('[aria-label="Timeline ruler"]') as HTMLElement;
    const playheadLeft = () => (ruler.querySelector('.playhead-cursor') as HTMLElement).style.left;

    // Skip to end: playhead lands on the clip's end (selection was
    // 0.88 s → 2.88 s at 100 px/s, so end = 2.88 s → 12 + 288 = 300px).
    fireEvent.click(container.querySelector('button[aria-label="Skip to end"]')!);
    await waitFor(() => expect(playheadLeft()).toBe('300px'));

    // Skip to start: back to 0 (12px offset).
    fireEvent.click(container.querySelector('button[aria-label="Skip to start"]')!);
    await waitFor(() => expect(playheadLeft()).toBe('12px'));
  });

  it('transport play without a selection stays open-ended (no end bound)', async () => {
    const rendered = renderApp();
    const { container, audioSpies } = rendered;
    await gotoProject(rendered);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toContain('Mono 1'));

    audioSpies.play.mockClear();
    const playButton = container.querySelector('button[aria-label="Play"]') as HTMLElement;
    fireEvent.click(playButton);

    await waitFor(() => expect(audioSpies.play).toHaveBeenCalled());
    const call = audioSpies.play.mock.calls.at(-1) as unknown[];
    expect(call[1]).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Track management (TrackControlSidePanel wiring, EditorLayout.tsx ~487-620)
// Seam: onAddTrackType (id/name allocation via Math.max(...)+1, immune to
// gaps left by deletes), onDuplicateTrack (group-copy invariant: fresh
// group iff the WHOLE source group was duplicated), onDeleteTrack (routes
// through confirmTrackDelete's real Dialog when the track has content).
// ---------------------------------------------------------------------------

describe('Track management', () => {
  it('Add new -> Mono allocates the next name number from existing names, not track count', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);

    expect(trackPanelNames(container)).toEqual([]);

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toEqual(['Mono 1']));

    await addTrackType(container, 'Mono');
    await waitFor(() => expect(trackPanelNames(container)).toEqual(['Mono 1', 'Mono 2']));
  });

  it('duplicating a track with a fully-grouped clip pair mints a fresh group untethered from the source', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // Generate Tracks seeds clip ids 1, 11, 21, 31 (track index*10+1) on
    // tracks 1..4 — track index 0 ("Track 1") holds clip id 1.

    // --- Build a second clip on track 0 via the real Cmd+D clip-duplicate
    // path (a different EditorLayout-adjacent handler than the one under
    // test, but the only real-UI way to get 2 clips on one generated
    // track without relying on the same random geometry Generate Tracks
    // produces). nextClipId is allocated as max(all clip ids)+1 = 32. ---
    act(() => {
      clipEl(container, 1).focus();
    });
    fireEvent.keyDown(document, { key: 'd', metaKey: true });
    await waitFor(() => expect(clipEl(container, 32)).toBeTruthy());

    // --- Select both clips on track 0 (clip 32 is already selected by the
    // duplicate; Cmd+click clip 1's header toggles it INTO the selection
    // without dropping clip 32 — TOGGLE_CLIP_SELECTION leaves other
    // clips' `selected` alone, per selectionReducer.ts). ---
    fireEvent.click(clipHeaderEl(container, 1), { metaKey: true });

    // --- Group them via Edit › Group clips, run from the command palette
    // (2026-10-14: the clip menu lost its Group / Ungroup rows to the
    // Figma frame; the pair lives in the Edit menu, on the selection). ---
    expect(await paletteRowEnabled('Group clips')).toBe(true);
    await runFromPalette('Group clips');
    // ⌘⇧G takes it apart and ⌘G makes it again (2026-12-01)
    fireEvent.keyDown(document, { key: 'G', code: 'KeyG', metaKey: true, shiftKey: true });
    expect(await paletteRowEnabled('Ungroup clips')).toBe(false);
    fireEvent.keyDown(document, { key: 'g', code: 'KeyG', metaKey: true });

    // Sanity: both clips are now grouped — with either selected alone,
    // Edit › Ungroup clips is live (a plain header click selects the one
    // clip, 2026-10-13).
    fireEvent.click(clipHeaderEl(container, 1));
    expect(await paletteRowEnabled('Ungroup clips')).toBe(true);
    fireEvent.click(clipHeaderEl(container, 32));
    expect(await paletteRowEnabled('Ungroup clips')).toBe(true);

    // --- Duplicate track 0 via the real TrackControlSidePanel "Duplicate"
    // path (the block under test). nextClipId is now
    // max(1,11,21,31,32)+1=33, so the clones land at ids 33 (clone of 1)
    // and 34 (clone of 32). ---
    await clickWhenReady(() => trackMenuButton(container, 0));
    await clickWhenReady(() => menuItem(container, 'Duplicate'));

    // Dropped adjacent to its source (insertAt: idx+1), per EditorLayout's
    // onDuplicateTrack comment.
    await waitFor(() => {
      expect(clipEl(container, 33)).toBeTruthy();
      expect(clipEl(container, 34)).toBeTruthy();
      expect(trackPanelNames(container)[1]).toBe('Track 1 (copy)');
    });

    // --- Group-copy invariant, proven entirely through DOM-observable
    // Ungroup-enabled state (no groupId is ever stamped into the DOM):
    // the whole source group (clips 1+32) was copied whole, so the clones
    // (33+34) come out grouped together in a FRESH group — never sharing
    // the source's group. The duplicate copies the clips' selected flags,
    // so every clip is selected now; Escape drops the clip selection
    // (2026-10-13) and a header click then selects that clip's group alone.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(clipHeaderEl(container, 33));
    expect(await paletteRowEnabled('Ungroup clips')).toBe(true); // clone has *a* group
    await runFromPalette('Ungroup clips'); // ungroups whatever group clip 33 is in

    // If 33 and 34 shared the clone group, ungrouping via 33 cleared 34's
    // groupId too.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(clipHeaderEl(container, 34));
    expect(await paletteRowEnabled('Ungroup clips')).toBe(false);

    // The SOURCE group (clips 1+32) must be untouched — proving the
    // clones' group was a distinct, fresh id, not a reference to the
    // source's.
    fireEvent.keyDown(document.body, { key: 'Escape' });
    fireEvent.click(clipHeaderEl(container, 1));
    expect(await paletteRowEnabled('Ungroup clips')).toBe(true);
  });

  it('a second click on a clip of a selected group selects that clip alone; its group-mates are outlined; Delete takes it alone (2026-12-09)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const selected = (id: number) =>
      container.querySelector(`[data-clip-id="${id}"] [data-selected]`)?.getAttribute('data-selected') === 'true';
    const mate = (id: number) => clipEl(container, id).hasAttribute('data-group-mate');

    // Three clips on track 0 (1, and its duplicates 32 and 33), grouped
    act(() => { clipEl(container, 1).focus(); });
    fireEvent.keyDown(document, { key: 'd', metaKey: true });
    await waitFor(() => expect(clipEl(container, 32)).toBeTruthy());
    fireEvent.keyDown(document, { key: 'd', metaKey: true });
    await waitFor(() => expect(clipEl(container, 33)).toBeTruthy());
    fireEvent.click(clipHeaderEl(container, 1), { metaKey: true });
    fireEvent.click(clipHeaderEl(container, 32), { metaKey: true });
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([true, true, true]));
    fireEvent.keyDown(document, { key: 'g', code: 'KeyG', metaKey: true });
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([false, false, false]));

    // The first click selects the group, whole; nothing is outlined
    fireEvent.click(clipHeaderEl(container, 1));
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([true, true, true]));
    expect([1, 32, 33].map(mate)).toEqual([false, false, false]);

    // The second click selects that clip alone — and the rest of its
    // group wears the outline
    fireEvent.click(clipHeaderEl(container, 1));
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([true, false, false]));
    expect([1, 32, 33].map(mate)).toEqual([false, true, true]);

    // A click on another clip of the group moves the selection to it
    fireEvent.click(clipHeaderEl(container, 32));
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([false, true, false]));
    expect([1, 32, 33].map(mate)).toEqual([true, false, true]);

    // Escape lets go, and the next click selects the group again
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([false, false, false]));
    expect([1, 32, 33].map(mate)).toEqual([false, false, false]);
    fireEvent.click(clipHeaderEl(container, 33));
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([true, true, true]));

    // Delete, with one clip selected alone, takes that clip and leaves
    // the others — still a group
    fireEvent.click(clipHeaderEl(container, 33));
    await waitFor(() => expect([1, 32, 33].map(selected)).toEqual([false, false, true]));
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(container.querySelector('[data-clip-id="33"]')).toBeNull());
    expect(clipEl(container, 1)).toBeTruthy();
    expect(clipEl(container, 32)).toBeTruthy();
    fireEvent.click(clipHeaderEl(container, 1));
    await waitFor(() => expect([1, 32].map(selected)).toEqual([true, true]));
  });

  it('a double-click on a track header selects all audio in the track: a time selection over its extent, scoped to it, the playhead at its start (2026-10-14)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // The selection bar's end timecode reads the range; all zeros before
    // (the selection read from the SELECTION MEASURE since 2026-11-19 — the status
    // bar's selection timecodes are off by default; '' with no selection)
    const selectionEnd = () => container.querySelector('[data-selection-measure]')?.textContent ?? '';
    const before = selectionEnd(); // no selection, no readout
    expect(before).toBe('');

    // Double-click track 2's header on its own surface — the name renames
    // on double-click, so aim at the panel, not the name
    const panel = trackPanels(container)[1];
    fireEvent.doubleClick(panel);
    await waitFor(() => expect(selectionEnd()).not.toBe(before));
    // The band is drawn in scope on track 2 (the canvas row's overlay colour, the Canvas tests' evidence)
    const bandColor = (idx: number) => ((container.querySelector(`[data-track-index="${idx}"] .track`) as HTMLElement).children[0] as HTMLElement).style.backgroundColor;
    expect(bandColor(1)).toContain('98, 119, 136');
    // The clicked track is the selection's one track
    expect(panel.className).toContain('track-control-panel--active');
    expect(trackPanels(container)[0].className).not.toContain('track-control-panel--active');
    expect(trackPanels(container)[2].className).not.toContain('track-control-panel--active');

    // A double-click on the NAME renames instead: no change to the selection scope
    const name = trackPanels(container)[2].querySelector('.track-control-panel__track-name-text') as HTMLElement;
    fireEvent.doubleClick(name);
    expect(trackPanels(container)[2].className).not.toContain('track-control-panel--active');
  });

  it('a plain click on a track header DROPS the time selection and selects that track (2026-10-14)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // (the selection read from the SELECTION MEASURE since 2026-11-19 — the status
    // bar's selection timecodes are off by default; '' with no selection)
    const selectionEnd = () => container.querySelector('[data-selection-measure]')?.textContent ?? '';
    const zero = selectionEnd();
    fireEvent.doubleClick(trackPanels(container)[1]);
    await waitFor(() => expect(selectionEnd()).not.toBe(zero));

    fireEvent.click(trackPanels(container)[0]);
    await waitFor(() => expect(selectionEnd()).toBe(zero));
    expect(trackPanels(container)[0].className).toContain('track-control-panel--active');
    expect(trackPanels(container)[1].className).not.toContain('track-control-panel--active');
  });

  it('Enter on a focused track header with a time range DROPS the range and selects that track (2026-10-14)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // (the selection read from the SELECTION MEASURE since 2026-11-19 — the status
    // bar's selection timecodes are off by default; '' with no selection)
    const selectionEnd = () => container.querySelector('[data-selection-measure]')?.textContent ?? '';
    const zero = selectionEnd();
    fireEvent.doubleClick(trackPanels(container)[1]); // a range on track 2
    await waitFor(() => expect(selectionEnd()).not.toBe(zero));

    // Focus track 1's header by keyboard and press Enter
    const panel0 = trackPanels(container)[0];
    act(() => { panel0.focus(); });
    fireEvent.keyDown(panel0, { key: 'Enter' });
    await waitFor(() => expect(selectionEnd()).toBe(zero));
    expect(panel0.className).toContain('track-control-panel--active');
    expect(trackPanels(container)[1].className).not.toContain('track-control-panel--active');
  });

  it('a click on a header CONTROL (the volume slider) never selects the track or drops the range (2026-10-14)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // (the selection read from the SELECTION MEASURE since 2026-11-19 — the status
    // bar's selection timecodes are off by default; '' with no selection)
    const selectionEnd = () => container.querySelector('[data-selection-measure]')?.textContent ?? '';
    const zero = selectionEnd();
    fireEvent.doubleClick(trackPanels(container)[1]); // a range on track 2
    await waitFor(() => expect(selectionEnd()).not.toBe(zero));
    const ranged = selectionEnd();

    const slider = trackPanels(container)[0].querySelector('input[type="range"]') as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '40' } });
    fireEvent.click(slider);
    // Give a selection change every chance to land, then assert nothing did
    await new Promise((r) => setTimeout(r, 50));
    expect(selectionEnd()).toBe(ranged);
    expect(trackPanels(container)[1].className).toContain('track-control-panel--active');
    expect(trackPanels(container)[0].className).not.toContain('track-control-panel--active');
  });

  it('a triple-click on a track header selects EVERY track, any range dropped (2026-10-14)', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    // (the selection read from the SELECTION MEASURE since 2026-11-19 — the status
    // bar's selection timecodes are off by default; '' with no selection)
    const selectionEnd = () => container.querySelector('[data-selection-measure]')?.textContent ?? '';
    const zero = selectionEnd();
    const panel = trackPanels(container)[1];
    // The browser's sequence: click, click, dblclick, click with detail 3
    fireEvent.click(panel, { detail: 1 });
    fireEvent.click(panel, { detail: 2 });
    fireEvent.doubleClick(panel);
    fireEvent.click(panel, { detail: 3 });
    await waitFor(() => expect(trackPanels(container).every((p) => p.className.includes('track-control-panel--active'))).toBe(true));
    expect(selectionEnd()).toBe(zero);
  });

  it('deleting a track with content routes through the confirm dialog and reindexes the remaining tracks', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    expect(trackPanelNames(container)).toEqual(['Track 1', 'Track 2', 'Track 3', 'Track 4']);

    await clickWhenReady(() => trackMenuButton(container, 1)); // "Track 2"
    await clickWhenReady(() => menuItem(container, 'Delete'));

    const overlay = await waitFor(() => {
      const el = container.querySelector('.dialog-overlay');
      if (!el) throw new Error('delete-confirm dialog did not open');
      return el as HTMLElement;
    });
    // Dialog.tsx always appends a live "(${currentWidth}px)" suffix to its
    // title (0px here — jsdom never lays out a real width) — match the
    // prefix rather than the exact title text.
    expect(within(overlay).getByText(/^Delete track\?/)).toBeTruthy();
    fireEvent.click(within(overlay).getByText('Delete'));

    await waitFor(() => {
      expect(trackPanelNames(container)).toEqual(['Track 1', 'Track 3', 'Track 4']);
    });
  });
});

// ---------------------------------------------------------------------------
// Focus routing (EditorLayout.tsx onTabOut/onShiftTabOut ~906-947,
// onShiftTabFromTrack ~1338-1374, onTabFromLastClip ~1375-1420,
// onRulerNavigateVertical ~1579-1617, onTabFromRuler/onShiftTabFromRuler
// ~1527-1578). These are the manual `document.querySelector` focus walks
// Task 1.1 will extract to utils — this net protects their DOM-query
// selector strings (`[aria-label*="track controls"]`, `[data-track-index]`,
// `[data-track-ruler-index]`, `[data-first-clip="true"]`, `[data-clip-id]`)
// and the cross-block `timelineRulerRef` hand-off between the track-panel
// column and the ruler column.
//
// Default accessibility profile is 'au4' (hierarchical tab nav, not flat),
// so these handlers are live — see AccessibilityProfileProvider's
// initialProfileId default and AU4_TAB_GROUPS_PROFILE's
// tabNavigation: 'hierarchical' (packages/core/src/accessibility/profiles.ts).
// showVerticalRulers defaults to true (App.tsx), so `[data-track-ruler-index]`
// elements are focusable throughout.
//
// Generate Tracks seeds 4 audio tracks (ids 1-4, clip ids 1/11/21/31 — see
// generateTracks()'s comment above), one clip per track, each clip being
// that track's [data-first-clip="true"].
// ---------------------------------------------------------------------------

describe('Focus routing', () => {
  it('Tab off a track-control-panel child (not the panel itself) jumps straight to that track\'s first clip — TrackControlPanel.onTabOut', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    // Focus a child control INSIDE track 0's panel via direct .focus() (not
    // a mouse click) — TrackControlPanel's childTabIndex is -1 in the
    // default (non-flat) profile, so children are only reachable
    // programmatically or via arrow-key roving, never native Tab. Using
    // .focus() (rather than fireEvent.click, which would set
    // focusFromMouseRef and reroute the very next Tab into an "outline
    // reveal" no-op per TrackControlPanel.tsx ~473) lands on the
    // `!isPanelFocused` branch that calls onTabOut directly.
    const menuButton = trackMenuButton(container, 0);
    act(() => {
      menuButton.focus();
    });
    expect(document.activeElement).toBe(menuButton);

    fireEvent.keyDown(menuButton, { key: 'Tab' });

    // Track 0 has one clip (id 1) — its only clip is data-first-clip="true"
    // — onTabOut's has-clips branch fires before the ruler/next-track
    // fallbacks are ever reached.
    expect(document.activeElement).toBe(clipEl(container, 1));
  });

  it('Shift+Tab from the FIRST track container focuses the timeline ruler via the shared timelineRulerRef — onShiftTabFromTrack', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    const track0 = container.querySelector('.track-wrapper[data-track-index="0"] .track') as HTMLElement;
    expect(track0).toBeTruthy();
    act(() => {
      track0.focus();
    });
    expect(document.activeElement).toBe(track0);

    fireEvent.keyDown(track0, { key: 'Tab', shiftKey: true });

    // trackIndex 0 - 1 = -1 < 0 → onShiftTabFromTrack's "first track" branch
    // focuses timelineRulerRef.current directly — the cross-block ref
    // hand-off from the track-panel column to the ruler column.
    const ruler = container.querySelector('[aria-label="Timeline ruler"]');
    expect(document.activeElement).toBe(ruler);
  });

  it('ArrowDown on track 0\'s vertical ruler moves focus to track 1\'s ruler and scrolls the canvas container — onRulerNavigateVertical', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    const ruler0 = container.querySelector('[data-track-ruler-index="0"]') as HTMLElement;
    expect(ruler0).toBeTruthy();
    act(() => {
      ruler0.focus();
    });
    expect(document.activeElement).toBe(ruler0);

    // jsdom never lays out real geometry — the scroll container's
    // clientHeight is always 0, so the "track bottom below viewport
    // bottom" branch (trackTop + trackHeight > viewportBottom) is always
    // taken, making the scrollTop write deterministic rather than
    // incidental. `.canvas-scroll-container` is scrollContainerRef's own
    // className (EditorLayout.tsx ~1211) — same element the handler writes
    // scrollTop on.
    const scrollEl = container.querySelector('.canvas-scroll-container') as HTMLElement;
    expect(scrollEl).toBeTruthy();
    expect(scrollEl.scrollTop).toBe(0);

    fireEvent.keyDown(ruler0, { key: 'ArrowDown' });

    const ruler1 = container.querySelector('[data-track-ruler-index="1"]') as HTMLElement;
    expect(document.activeElement).toBe(ruler1);
    expect(scrollEl.scrollTop).toBeGreaterThan(0);
  });

  it('Tab off the ruler focuses the NEXT track\'s container; Shift+Tab from the ruler returns to THIS track\'s last clip — onTabFromRuler / onShiftTabFromRuler', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    const ruler0 = container.querySelector('[data-track-ruler-index="0"]') as HTMLElement;
    act(() => {
      ruler0.focus();
    });

    fireEvent.keyDown(ruler0, { key: 'Tab' });
    const track1 = container.querySelector('.track-wrapper[data-track-index="1"] .track');
    expect(document.activeElement).toBe(track1);

    // Shift+Tab back from ruler 0 lands on track 0's only clip (id 1) —
    // its own last (and only) clip, not track 1's.
    act(() => {
      ruler0.focus();
    });
    fireEvent.keyDown(ruler0, { key: 'Tab', shiftKey: true });
    expect(document.activeElement).toBe(clipEl(container, 1));
  });

  it('Tab off the last clip on a track focuses that SAME track\'s ruler (not the next track) — onTabFromLastClip', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);

    // Clip 1 is track 0's only (and therefore last) clip.
    act(() => {
      clipEl(container, 1).focus();
    });
    expect(document.activeElement).toBe(clipEl(container, 1));

    fireEvent.keyDown(clipEl(container, 1), { key: 'Tab' });

    const ruler0 = container.querySelector('[data-track-ruler-index="0"]');
    expect(document.activeElement).toBe(ruler0);
  });

  it('effects panel moves between docks via its tab menu (no in-app Float)', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');

    // Open the effects panel from the track's Effects button — it docks left
    const effectsButton = Array.from(container.querySelectorAll('button'))
      .find((b) => b.textContent?.trim() === 'Effects')!;
    fireEvent.click(effectsButton);
    await waitFor(() =>
      expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
    );

    const menuItem = (label: string) =>
      Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'))
        .find((el) => el.textContent?.trim() === label);

    // The in-app Float placement is gone — the OS window is THE floating form
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    expect(menuItem('Float')).toBeUndefined();
    expect(menuItem('Open in window')).toBeTruthy();

    // Dock it right — the right dock hosts the Effects tab
    fireEvent.click(menuItem('Dock right')!);
    await waitFor(() => expect(container.querySelector('.side-panel--right')).toBeTruthy());
    const rightDock = container.querySelector('.side-panel--right')!;
    expect(rightDock.querySelector('button[aria-label="Effects menu"]')).toBeTruthy();

    // Dock it back left
    fireEvent.click(rightDock.querySelector('button[aria-label="Effects menu"]')!);
    fireEvent.click(menuItem('Dock left')!);
    await waitFor(() => expect(container.querySelector('.side-panel--right')).toBeNull());
    expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy();

    // …and into the BOTTOM DRAWER (2026-11-10): its Effects tab, the
    // sections side by side; the side dock lets it go
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    fireEvent.click(menuItem('Dock bottom')!);
    await waitFor(() => expect(container.querySelector('.effects-panel--columns')).toBeTruthy());
    expect(container.querySelectorAll('.effects-panel')).toHaveLength(1);
    expect(Array.from(container.querySelectorAll('[role="tab"][aria-selected="true"]')).some((t) => t.textContent?.includes('Effects'))).toBe(true);
    // Its menu offers the sides again, not the drawer it is in
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    expect(menuItem('Dock bottom')).toBeUndefined();
    fireEvent.click(menuItem('Dock left')!);
    await waitFor(() => expect(container.querySelector('.effects-panel--columns')).toBeNull());
    expect(container.querySelector('.effects-panel')).toBeTruthy();
  });

  it('THE MIXER DOCKS LEFT OR RIGHT (2026-11-10): from the drawer to a side dock and back, by its tab menu', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    const menuItem = (label: string) =>
      Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'))
        .find((el) => el.textContent?.trim() === label);
    const mixerMenu = () => container.querySelector('button[aria-label="Mixer menu"]') as HTMLElement;

    // It starts in the drawer
    openMixer();
    await waitFor(() => expect(container.querySelector('[data-drawer-group] .mixer-panel, [data-drawer-group] [class*="mixer"]')).toBeTruthy());
    expect(mixerMenu()).toBeTruthy();

    // Dock left: the left dock takes it and the drawer, its only tab gone, closes
    fireEvent.click(mixerMenu());
    expect(menuItem('Dock bottom')).toBeUndefined(); // it is there already
    fireEvent.click(menuItem('Dock left')!);
    await waitFor(() => expect(container.querySelector('.side-panel--left button[aria-label="Mixer menu"]')).toBeTruthy());
    expect(container.querySelector('[data-bottom-drawer]')).toBeNull();

    // …right
    fireEvent.click(mixerMenu());
    fireEvent.click(menuItem('Dock right')!);
    await waitFor(() => expect(container.querySelector('.side-panel--right button[aria-label="Mixer menu"]')).toBeTruthy());

    // …and back to the drawer; Close closes it wherever it is
    fireEvent.click(mixerMenu());
    fireEvent.click(menuItem('Dock bottom')!);
    await waitFor(() => expect(container.querySelector('[data-bottom-drawer]')).toBeTruthy());
    fireEvent.click(mixerMenu());
    fireEvent.click(menuItem('Close')!);
    await waitFor(() => expect(container.querySelector('[data-bottom-drawer]')).toBeNull());
  });

  it('THE DRAWER IS A ROW OF PANELS (2026-11-10): Mixer and Effects side by side, each its own panel, and back into one', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    const menuItem = (label: string) =>
      Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'))
        .find((el) => el.textContent?.trim() === label);
    const panels = () => Array.from(container.querySelectorAll('[data-drawer-group]')).map((g) =>
      Array.from(g.querySelectorAll('[role="tab"]')).map((t) => t.textContent?.replace(/[^A-Za-z ]/g, '').trim()));

    // The mixer opens the drawer; Effects docks into it, joining the mixer's panel
    openMixer();
    const effectsButton = Array.from(container.querySelectorAll('button')).find((b) => b.textContent?.trim() === 'Effects')!;
    fireEvent.click(effectsButton);
    await waitFor(() => expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy());
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    fireEvent.click(menuItem('Dock bottom')!);
    await waitFor(() => expect(panels()).toEqual([['Mixer', 'Effects']]));

    // Its own panel, beside the mixer's
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    fireEvent.click(menuItem('Move to new panel')!);
    await waitFor(() => expect(panels()).toEqual([['Mixer'], ['Effects']]));
    expect(container.querySelectorAll('.bottom-drawer__splitter')).toHaveLength(1);
    // both show at once: the mixer's strip and the effects panel
    expect(container.querySelector('[data-drawer-group] .effects-panel--columns')).toBeTruthy();

    // And back: into the panel on the left
    fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
    expect(menuItem('Move to new panel')).toBeUndefined();
    fireEvent.click(menuItem('Move to left panel')!);
    await waitFor(() => expect(panels()).toEqual([['Mixer', 'Effects']]));
    expect(container.querySelector('.bottom-drawer__splitter')).toBeNull();
  });

  it('tearing a docked tab pops the panel into its OS window mid-drag and docks on release', async () => {
    const iframes: HTMLIFrameElement[] = [];
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => {
      const iframe = document.createElement('iframe');
      document.body.appendChild(iframe);
      iframes.push(iframe);
      return iframe.contentWindow! as Window & typeof globalThis;
    });

    try {
      const rendered = renderApp();
      const { container } = rendered;
      await gotoProject(rendered);
      await addTrackType(container, 'Mono');

      const editorRow = container.querySelector<HTMLElement>('.editor-main-row')!;
      editorRow.getBoundingClientRect = () => ({
        top: 100, bottom: 700, left: 0, right: 1200,
        width: 1200, height: 600, x: 0, y: 100, toJSON: () => ({}),
      });

      // Open the effects panel — docked left, its tab in the dock header
      const effectsButton = Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Effects')!;
      fireEvent.click(effectsButton);
      await waitFor(() =>
        expect(container.querySelector('[role="tab"][data-tab-id="effects"]')).toBeTruthy(),
      );
      const tab = container.querySelector<HTMLElement>('[role="tab"][data-tab-id="effects"]')!;

      // Drag the tab DOWN past the tear-off threshold — the panel pops
      // into its OS window under the pointer, mid-gesture
      fireEvent.pointerDown(tab, { button: 0, clientX: 60, clientY: 110 });
      fireEvent.pointerMove(document, { clientX: 70, clientY: 160, screenX: 70, screenY: 160 });
      await waitFor(() => {
        const win = iframes[iframes.length - 1]?.contentWindow;
        expect(win?.document.querySelector('.popout-panel-root')).toBeTruthy();
      });
      // The in-app dock is gone
      expect(container.querySelector('button[aria-label="Effects menu"]')).toBeNull();

      // The SAME drag continues: moving lights up zones
      fireEvent.pointerMove(document, { clientX: 1160, clientY: 400, screenX: 1160, screenY: 400, buttons: 1 });
      expect(container.querySelector('[data-dock-zone="right"]')?.getAttribute('data-active')).toBe('true');
      // Still held — nothing docked yet
      expect(container.querySelector('.side-panel--right')).toBeNull();

      // Release over the right zone: docked right, popout torn down
      fireEvent.pointerUp(document, { clientX: 1160, clientY: 400, screenX: 1160, screenY: 400 });
      await waitFor(() => expect(container.querySelector('.side-panel--right')).toBeTruthy());
      expect(container.querySelector('[data-dock-zone="right"]')).toBeNull();
      expect(
        container.querySelector('.side-panel--right button[aria-label="Effects menu"]'),
      ).toBeTruthy();
    } finally {
      openSpy.mockRestore();
      iframes.forEach((el) => el.remove());
    }
  });

  it('dragging the OS popout by its header highlights zones and docks ONLY on release', async () => {
    const iframes: HTMLIFrameElement[] = [];
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => {
      const iframe = document.createElement('iframe');
      document.body.appendChild(iframe);
      iframes.push(iframe);
      return iframe.contentWindow! as Window & typeof globalThis;
    });
    // Make screen→main-viewport translation the identity: origin (0,0),
    // zero chrome offset
    const screenXDesc = Object.getOwnPropertyDescriptor(window, 'screenX');
    const outerHeightDesc = Object.getOwnPropertyDescriptor(window, 'outerHeight');
    Object.defineProperty(window, 'screenX', { value: 0, configurable: true });
    Object.defineProperty(window, 'screenY', { value: 0, configurable: true });
    Object.defineProperty(window, 'outerHeight', { value: window.innerHeight, configurable: true });

    try {
      const rendered = renderApp();
      const { container } = rendered;
      await gotoProject(rendered);
      await addTrackType(container, 'Mono');

      const editorRow = container.querySelector<HTMLElement>('.editor-main-row')!;
      editorRow.getBoundingClientRect = () => ({
        top: 100, bottom: 700, left: 0, right: 1200,
        width: 1200, height: 600, x: 0, y: 100, toJSON: () => ({}),
      });

      const effectsButton = Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Effects')!;
      fireEvent.click(effectsButton);
      await waitFor(() =>
        expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
      );
      const menuItem = (label: string) =>
        Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'))
          .find((el) => el.textContent?.trim() === label)!;
      fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
      fireEvent.click(menuItem('Open in window'));

      const popoutWindow = () => iframes[iframes.length - 1].contentWindow!;
      await waitFor(() =>
        expect(popoutWindow().document.querySelector('.popout-panel__header')).toBeTruthy(),
      );
      const header = popoutWindow().document.querySelector<HTMLElement>('.popout-panel__header')!;

      const pev = (type: string, screenX: number, screenY: number) =>
        act(() => {
          header.dispatchEvent(new MouseEvent(type, {
            bubbles: true, cancelable: true, button: 0, screenX, screenY,
          }));
        });

      // Grab the header and drag over the left dock band
      pev('pointerdown', 500, 300);
      pev('pointermove', 480, 320); // past the 3px threshold
      pev('pointermove', 40, 400);  // into the left band
      expect(container.querySelector('[data-dock-zone="left"]')?.getAttribute('data-active')).toBe('true');
      // Still HELD: nothing docks while hovering the zone
      expect(container.querySelector('button[aria-label="Effects menu"]')).toBeNull();

      // Release: NOW it docks, overlays clear, popout torn down
      pev('pointerup', 40, 400);
      await waitFor(() =>
        expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
      );
      expect(container.querySelector('[data-dock-zone="left"]')).toBeNull();
    } finally {
      openSpy.mockRestore();
      iframes.forEach((el) => el.remove());
      if (screenXDesc) Object.defineProperty(window, 'screenX', screenXDesc);
      if (outerHeightDesc) Object.defineProperty(window, 'outerHeight', outerHeightDesc);
    }
  });

  it('effects panel opens in its own window and re-docks when that window closes', async () => {
    // Stand in for window.open with iframe-backed REAL documents so the
    // portal has somewhere to render (jsdom can't open actual windows).
    // A FRESH iframe per call — popout.close() destroys a jsdom window,
    // so a reopened popout needs a new one.
    const iframes: HTMLIFrameElement[] = [];
    let popoutWindow!: Window;
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => {
      const iframe = document.createElement('iframe');
      document.body.appendChild(iframe);
      iframes.push(iframe);
      popoutWindow = iframe.contentWindow!;
      return popoutWindow as Window & typeof globalThis;
    });

    try {
      const rendered = renderApp();
      const { container } = rendered;
      await gotoProject(rendered);
      await addTrackType(container, 'Mono');

      const effectsButton = Array.from(container.querySelectorAll('button'))
        .find((b) => b.textContent?.trim() === 'Effects')!;
      fireEvent.click(effectsButton);
      await waitFor(() =>
        expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
      );

      const menuItem = (label: string) =>
        Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'))
          .find((el) => el.textContent?.trim() === label)!;

      fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
      fireEvent.click(menuItem('Open in window'));

      // The panel's DOM portals into the popout document; the in-app dock is gone
      await waitFor(() => {
        const root = popoutWindow.document.querySelector('.popout-panel-root');
        expect(root).toBeTruthy();
        expect(root!.childElementCount).toBeGreaterThan(0);
      });
      expect(container.querySelector('button[aria-label="Effects menu"]')).toBeNull();
      expect(popoutWindow.document.title).toBe('Effects');
      // The popout draws its own header (drag region for the frameless
      // Electron window) carrying the same ⋯ menu as the docked tab —
      // no ✕: Close lives in the menu (2026-09-10 decision)
      const popoutMenuButton = () =>
        popoutWindow.document.querySelector<HTMLButtonElement>('button[aria-label="Effects menu"]');
      expect(popoutMenuButton()).toBeTruthy();

      // Closing the OS window (pagehide) re-docks the panel left
      popoutWindow.dispatchEvent(new Event('pagehide'));
      await waitFor(() =>
        expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
      );

      // Round two: the ⋯ menu works from INSIDE the popout document
      // (menu + items portal there too) — Dock right brings it home
      fireEvent.click(container.querySelector('button[aria-label="Effects menu"]')!);
      fireEvent.click(menuItem('Open in window'));
      await waitFor(() => expect(popoutMenuButton()).toBeTruthy());
      const popoutMenuItem = (label: string) =>
        Array.from(
          popoutWindow.document.querySelectorAll<HTMLElement>('.context-menu-item, [role="menuitem"]'),
        ).find((el) => el.textContent?.trim() === label);
      fireEvent.click(popoutMenuButton()!);
      await waitFor(() => expect(popoutMenuItem('Dock right')).toBeTruthy());
      fireEvent.click(popoutMenuItem('Dock right')!);
      await waitFor(() =>
        expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy(),
      );
    } finally {
      openSpy.mockRestore();
      iframes.forEach((el) => el.remove());
    }
  });
});

// ---------------------------------------------------------------------------
// THE MASTER ROW (2026-12-15): pinned under the tracks in the header column
// and the canvas, shown from Tracks › Show master track or the Add new
// flyout; hidden automation still plays and says so.
// ---------------------------------------------------------------------------
/** A lane header's parameter Dropdown: open it and pick an option (its list
 *  is portalled to the body) */
/** Pick a parameter in a lane's Dropdown: "Volume", or "Reverb: Wet/Dry" —
 *  an effect is a parent row whose own list holds its parameters */
async function pickLaneParam(header: HTMLElement, param: string): Promise<void> {
  fireEvent.click(header.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement);
  const [first, second] = param.split(': ');
  const mainRow = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'))
    .find((o) => (o.querySelector('.dropdown__option-label')?.textContent ?? o.textContent)?.trim() === label);
  if (!second) {
    await clickWhenReady(() => {
      const option = mainRow(first);
      if (!option) throw new Error(`no "${param}" in the lane's parameter dropdown`);
      return option;
    });
    return;
  }
  await waitFor(() => expect(mainRow(first)).toBeTruthy());
  fireEvent.mouseEnter(mainRow(first)!);
  await clickWhenReady(() => {
    const option = Array.from(document.querySelectorAll<HTMLElement>('.dropdown__menu--sub > [role="option"]')).find((o) => o.textContent?.trim() === second);
    if (!option) throw new Error(`no "${param}" in the lane's parameter dropdown`);
    return option;
  });
}

/** AUTOMATION LANES: the track menu's Add automation lane adds an EMPTY lane;
 *  its header's Dropdown ("Choose parameter") gives it a parameter */
async function addLane(container: HTMLElement, trackIndex: number, param?: string): Promise<void> {
  const before = container.querySelectorAll(`[data-automation-lane][data-track-index="${trackIndex}"]`).length;
  fireEvent.click(trackMenuButton(container, trackIndex));
  await clickWhenReady(() => menuItem(container, 'Add automation lane'));
  await waitFor(() => expect(container.querySelectorAll(`[data-automation-lane][data-track-index="${trackIndex}"]`).length).toBe(before + 1));
  if (!param) return;
  const empty = container.querySelector(`[data-track-row-with-lanes="${trackIndex}"] [data-automation-lane-header="empty"]`) as HTMLElement;
  await pickLaneParam(empty, param);
  await waitFor(() => expect(container.querySelector(`[data-track-row-with-lanes="${trackIndex}"] [data-automation-lane-header="empty"]`)).toBeNull());
}

describe('automation lanes (2026-12-15)', () => {
  it('Add automation lane adds an EMPTY lane in all three columns; picking Volume in its header makes it editable, no tool', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    expect(trackPanels(container).length).toBeGreaterThan(1);
    const tracksBefore = trackPanels(container).length;
    await addLane(container, 0);
    // Empty: a lane, a header asking for its parameter, a blank ruler cell, no line
    const empty = container.querySelector('[data-automation-lane="empty"][data-track-index="0"]') as HTMLElement;
    expect(empty.querySelector('[data-automation-lane-editor]')).toBeNull();
    expect(container.querySelector('[data-automation-lane-header="empty"]')?.textContent).toContain('Choose parameter');
    expect(container.querySelectorAll('[data-ruler-lane]')).toHaveLength(1);
    expect(container.querySelector('[data-ruler-lane] [data-envelope-db-ruler]')).toBeNull();
    await pickLaneParam(container.querySelector('[data-automation-lane-header="empty"]') as HTMLElement, 'Volume');
    // The canvas lane, its header in the header column, its dB ruler
    const lane = await waitFor(() => {
      const el = container.querySelector('[data-automation-lane="volume"][data-track-index="0"]');
      if (!el) throw new Error('no lane yet');
      return el as HTMLElement;
    });
    expect(container.querySelector('[data-track-row-with-lanes="0"] [data-automation-lane-header="volume"]')).toBeTruthy();
    expect(container.querySelector('[data-ruler-lane] [data-envelope-db-ruler]')).toBeTruthy();
    // A lane is not a track
    expect(trackPanels(container).length).toBe(tracksBefore);
    // The Clip envelope tool is off, and a click on the line adds a point
    expect(container.querySelector('[aria-label="Clip envelope"][aria-pressed="true"]')).toBeNull();
    const editor = lane.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    const height = parseFloat(lane.style.height) - 1;
    const zeroDbY = (height - 3) - ((60 / 72) ** 3) * (height - 3);
    fireEvent.mouseDown(editor, { clientX: 300, clientY: zeroDbY });
    fireEvent.mouseUp(document, { clientX: 300, clientY: zeroDbY });
    await waitFor(() => expect(lane.querySelectorAll('svg circle').length).toBeGreaterThan(0));
    // Remove lane takes it away
    fireEvent.click(container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
    await clickWhenReady(() => menuItem(container, 'Remove lane'));
    await waitFor(() => expect(container.querySelector('[data-automation-lane="volume"]')).toBeNull());
  });
});

describe('a track takes as many lanes as you like (2026-12-15)', () => {
  it('lanes are added as many as you like; two Volume lanes are views of one curve', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    for (const param of ['Volume', 'Pan', 'Volume']) await addLane(container, 0, param);
    const lanesOf0 = () => Array.from(container.querySelectorAll('[data-automation-lane][data-track-index="0"]')) as HTMLElement[];
    await waitFor(() => expect(lanesOf0()).toHaveLength(3));
    expect(lanesOf0().map((l) => l.getAttribute('data-automation-lane'))).toEqual(['volume', 'pan', 'volume']);
    expect(container.querySelectorAll('[data-track-row-with-lanes="0"] [data-automation-lane-header]')).toHaveLength(3);
    expect(Array.from(container.querySelectorAll('[data-ruler-lane] [data-envelope-db-ruler]')).map((r) => r.getAttribute('data-ruler-kind'))).toEqual(['db', 'pan', 'db']);
    // A point added in the first Volume lane shows in the second
    const first = lanesOf0()[0];
    const editor = first.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    const h = parseFloat(first.style.height) - 1;
    const zeroDbY = (h - 3) - ((60 / 72) ** 3) * (h - 3);
    fireEvent.mouseDown(editor, { clientX: 300, clientY: zeroDbY });
    fireEvent.mouseUp(document, { clientX: 300, clientY: zeroDbY });
    await waitFor(() => expect(lanesOf0()[2].querySelectorAll('svg circle').length).toBeGreaterThan(0));
    expect(lanesOf0()[1].querySelectorAll('svg circle').length).toBe(0);
    // The Pan lane's Dropdown points it at Volume: it shows that curve too
    const panHeader = container.querySelectorAll('[data-track-row-with-lanes="0"] [data-automation-lane-header]')[1] as HTMLElement;
    await pickLaneParam(panHeader, 'Volume');
    await waitFor(() => expect(lanesOf0()[1].getAttribute('data-automation-lane')).toBe('volume'));
    await waitFor(() => expect(lanesOf0()[1].querySelectorAll('svg circle').length).toBeGreaterThan(0));
  });
});

describe('effect parameters in automation lanes (2026-12-15)', () => {
  it('a lane\'s Dropdown lists each of the track\'s effects as a parent with its parameters; picking one gives the lane that parameter\'s line and scale', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    // Generate Tracks' first track has a Reverb and a Compressor
    await generateTracks(container, getByText);
    await addLane(container, 0);
    const header = container.querySelector('[data-track-row-with-lanes="0"] [data-automation-lane-header]') as HTMLElement;
    fireEvent.click(header.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement);
    await waitFor(() => expect(document.querySelectorAll('.dropdown__menu [role="option"]').length).toBeGreaterThan(2));
    // Each effect is a PARENT row; its parameters are in its own list
    const labels = Array.from(document.querySelectorAll('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'))
      .map((o) => (o.querySelector('.dropdown__option-label')?.textContent ?? o.textContent)?.trim());
    expect(labels).toEqual(['Volume', 'Pan', 'Reverb', 'Compressor']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    fireEvent.mouseDown(document.body);
    await waitFor(() => expect(document.querySelector('.dropdown__menu')).toBeNull());
    await pickLaneParam(header, 'Reverb: Wet/Dry');
    const lane = () => container.querySelector('[data-automation-lane][data-track-index="0"]') as HTMLElement;
    await waitFor(() => expect(lane().getAttribute('data-automation-lane')).toBe('fx:1:wet'));
    expect(lane().querySelector('[data-automation-lane-editor]')).toBeTruthy();
    const ruler = container.querySelector('[data-ruler-lane] [data-envelope-db-ruler]') as HTMLElement;
    expect(ruler.getAttribute('data-ruler-kind')).toBe('linear');
    expect(Array.from(ruler.querySelectorAll('.vertical-ruler__label')).map((l) => l.textContent)).toEqual(['100', '50', '0']);
    // A track with no effects offers Volume and Pan alone
    await addLane(container, 3);
    const other = container.querySelector('[data-track-row-with-lanes="3"] [data-automation-lane-header]') as HTMLElement;
    fireEvent.click(other.querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement);
    await waitFor(() => expect(document.querySelectorAll('.dropdown__menu [role="option"]').length).toBe(2));
  });
});

describe('controls follow their automation (2026-12-15)', () => {
  it('the track header\'s pan knob shows its Pan lane\'s value at the playhead, and does not turn while the lane has points', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const panKnob = () => container.querySelector('[data-track-panel-index="0"] .knob[role="slider"]') as HTMLElement;
    expect(panKnob().getAttribute('aria-valuenow')).toBe('0');
    await addLane(container, 0, 'Pan');
    // A point on the Pan line (a click on it, at the centre), dragged to the top: hard left
    const lane = container.querySelector('[data-automation-lane="pan"][data-track-index="0"]') as HTMLElement;
    const editor = () => lane.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    const h = parseFloat(lane.style.height) - 1;
    fireEvent.mouseDown(editor(), { clientX: 300, clientY: h / 2 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: h / 2 });
    await waitFor(() => expect(lane.querySelectorAll('svg circle').length).toBeGreaterThan(0));
    fireEvent.mouseDown(editor(), { clientX: 300, clientY: h / 2 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: h / 2 - 10 });
    fireEvent.mouseMove(document, { clientX: 300, clientY: -20 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: -20 });
    await waitFor(() => expect(panKnob().getAttribute('aria-valuenow')).toBe('-100'));
    // The curve has the pan: a turn of the knob changes nothing
    fireEvent.keyDown(panKnob(), { key: 'ArrowRight' });
    fireEvent.keyDown(panKnob(), { key: 'ArrowUp' });
    expect(panKnob().getAttribute('aria-valuenow')).toBe('-100');
    // A track with no Pan lane keeps its own knob
    expect((container.querySelector('[data-track-panel-index="1"] .knob[role="slider"]') as HTMLElement).getAttribute('aria-valuenow')).toBe('0');
  });
});

// 2026-12-15, "how can I collapse the lanes to save height?"
describe('folding a track\'s automation lanes away (2026-12-15)', () => {
  const laneCounts = (container: HTMLElement) => ({
    canvas: container.querySelectorAll('[data-automation-lane][data-track-index="0"]').length,
    header: container.querySelectorAll('[data-track-row-with-lanes="0"] [data-track-lane-row]').length,
    ruler: container.querySelectorAll('[data-ruler-lane]').length,
  });
  // Since 2026-12-16 (a trial, "build C"): the lanes' own HEADING ROW folds
  // them, in place of the chevron in the track's header
  const heading = (container: HTMLElement) => container.querySelector('[data-track-row-with-lanes="0"] [data-track-lanes-heading]') as HTMLElement | null;
  const toggle = (container: HTMLElement) => heading(container)?.querySelector('[data-track-lanes-toggle]') as HTMLElement | null;
  const headingStrips = (container: HTMLElement) => ({
    canvas: Array.from(container.querySelectorAll<HTMLElement>('[data-automation-lanes-heading][data-track-index="0"]')).map((h) => h.style.height),
    header: heading(container)?.style.height,
    ruler: Array.from(container.querySelectorAll<HTMLElement>('[data-ruler-lanes-heading]')).map((h) => h.style.height),
  });

  it('the lanes\' heading row hides every lane in all three columns and brings them back, staying itself; the track menu does the same', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    // No lanes: no heading row anywhere, and no chevron in the header ever
    expect(heading(container)).toBeNull();
    expect(container.querySelector('[data-automation-lanes-heading]')).toBeNull();
    await addLane(container, 0, 'Volume');
    await addLane(container, 0, 'Pan');
    expect(container.querySelector('[data-lanes-chevron]')).toBeNull();
    expect(laneCounts(container)).toEqual({ canvas: 2, header: 2, ruler: 2 });
    expect(headingStrips(container)).toEqual({ canvas: ['32px'], header: '32px', ruler: ['32px'] });
    expect(toggle(container)!.getAttribute('aria-expanded')).toBe('true');
    expect(toggle(container)!.textContent).toBe('Automation2 lanes');
    // The lanes start under the heading row
    const track = container.querySelector('[data-track-row-with-lanes="0"] .resizable-panel') as HTMLElement;
    const firstLane = container.querySelector('[data-automation-lane][data-track-index="0"]') as HTMLElement;
    expect(parseFloat(firstLane.style.top)).toBe(parseFloat(track.style.height) + 32);

    fireEvent.click(toggle(container)!);
    await waitFor(() => expect(laneCounts(container)).toEqual({ canvas: 0, header: 0, ruler: 0 }));
    // The heading row stays in all three columns: it is the way back
    expect(headingStrips(container)).toEqual({ canvas: ['32px'], header: '32px', ruler: ['32px'] });
    expect(toggle(container)!.getAttribute('aria-label')).toBe('Show 2 automation lanes');

    fireEvent.click(toggle(container)!);
    await waitFor(() => expect(laneCounts(container)).toEqual({ canvas: 2, header: 2, ruler: 2 }));

    // Its + adds an empty lane and folds nothing
    fireEvent.click(heading(container)!.querySelector('button[aria-label="Add automation lane"]') as HTMLElement);
    await waitFor(() => expect(laneCounts(container)).toEqual({ canvas: 3, header: 3, ruler: 3 }));
    expect(toggle(container)!.textContent).toBe('Automation3 lanes');
    fireEvent.click(trackMenuButton(container, 0));
    await clickWhenReady(() => menuItem(container, 'Hide automation lanes'));
    await waitFor(() => expect(laneCounts(container).canvas).toBe(0));
    fireEvent.click(trackMenuButton(container, 0));
    await clickWhenReady(() => menuItem(container, 'Show automation lanes'));
    await waitFor(() => expect(laneCounts(container)).toEqual({ canvas: 3, header: 3, ruler: 3 }));
  });

  // "Should I be able to resize each one?"
  it('a drag on a lane\'s bottom edge resizes THAT lane in all three columns, inside 44–400; a double-click puts it back to 64', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await addLane(container, 0, 'Volume');
    await addLane(container, 0, 'Pan');
    const heights = () => ({
      header: Array.from(container.querySelectorAll<HTMLElement>('[data-track-row-with-lanes="0"] [data-track-lane-row]')).map((r) => r.style.height),
      canvas: Array.from(container.querySelectorAll<HTMLElement>('[data-automation-lane][data-track-index="0"]')).map((r) => r.style.height),
      ruler: Array.from(container.querySelectorAll<HTMLElement>('[data-ruler-lane]')).map((r) => r.style.height),
    });
    expect(heights()).toEqual({ header: ['64px', '64px'], canvas: ['64px', '64px'], ruler: ['64px', '64px'] });
    const edge = () => container.querySelectorAll<HTMLElement>('[data-track-row-with-lanes="0"] [data-track-lane-resize]')[0];
    fireEvent.mouseDown(edge(), { button: 0, clientY: 200 });
    fireEvent.mouseMove(document, { clientY: 240 });
    fireEvent.mouseUp(document);
    await waitFor(() => expect(heights()).toEqual({ header: ['104px', '64px'], canvas: ['104px', '64px'], ruler: ['104px', '64px'] }));
    // The floor and the ceiling
    fireEvent.mouseDown(edge(), { button: 0, clientY: 200 });
    fireEvent.mouseMove(document, { clientY: 0 });
    await waitFor(() => expect(heights().header[0]).toBe('44px'));
    fireEvent.mouseMove(document, { clientY: 900 });
    await waitFor(() => expect(heights().header[0]).toBe('400px'));
    fireEvent.mouseUp(document);
    fireEvent.doubleClick(edge());
    await waitFor(() => expect(heights()).toEqual({ header: ['64px', '64px'], canvas: ['64px', '64px'], ruler: ['64px', '64px'] }));
  });

  it('a lane added to a track whose lanes are folded away unfolds them, so it is seen', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await addLane(container, 0, 'Volume');
    fireEvent.click(toggle(container)!);
    await waitFor(() => expect(laneCounts(container).canvas).toBe(0));
    fireEvent.click(trackMenuButton(container, 0));
    await clickWhenReady(() => menuItem(container, 'Add automation lane'));
    await waitFor(() => expect(laneCounts(container)).toEqual({ canvas: 2, header: 2, ruler: 2 }));
  });
});

// 2026-12-16, "an issue I'm having is fighting the urge to click a lane to
// select it" → "Try it"
describe('selecting an automation lane (2026-12-16)', () => {
  const setup = async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    await addTrackType(rendered.container, 'Mono');
    await addTrackType(rendered.container, 'Mono');
    await addLane(rendered.container, 0, 'Volume');
    await addLane(rendered.container, 0, 'Pan');
    return rendered.container;
  };
  // Which lane is marked selected, per column, by its place in the stack
  const marked = (container: HTMLElement) => {
    const at = (sel: string) => Array.from(container.querySelectorAll(sel)).findIndex((el) => el.hasAttribute('data-lane-selected'));
    return {
      header: at('[data-track-row-with-lanes="0"] [data-track-lane-row]'),
      canvas: at('[data-automation-lane][data-track-index="0"]'),
      ruler: at('[data-ruler-lane]'),
    };
  };
  const all = (i: number) => ({ header: i, canvas: i, ruler: i });
  const rowMain = (container: HTMLElement, i: number) => container.querySelectorAll<HTMLElement>('[data-track-row-with-lanes="0"] [data-track-lane-row] [data-track-lane-main]')[i];
  const trackSelected = (container: HTMLElement, i: number) => container.querySelector(`[data-track-panel-index="${i}"]`)?.classList.contains('track-control-panel--active');

  it('a click on a lane\'s row selects that lane in all three columns, and its track; a click on the track\'s header lets the lane go', async () => {
    const container = await setup();
    expect(marked(container)).toEqual(all(-1));
    fireEvent.click(rowMain(container, 1));
    await waitFor(() => expect(marked(container)).toEqual(all(1)));
    expect(trackSelected(container, 0)).toBe(true);
    // Another lane: the selection moves
    fireEvent.click(rowMain(container, 0));
    await waitFor(() => expect(marked(container)).toEqual(all(0)));
    // The track's own header: the track stays selected, the lane is let go
    fireEvent.click(container.querySelector('[data-track-panel-index="0"]') as HTMLElement);
    await waitFor(() => expect(marked(container)).toEqual(all(-1)));
    expect(trackSelected(container, 0)).toBe(true);
  });

  it('a click in the lane on the canvas, off its line, selects it; another track, or Escape, lets it go', async () => {
    const container = await setup();
    const lane = container.querySelectorAll<HTMLElement>('[data-automation-lane][data-track-index="0"]')[1];
    fireEvent.mouseDown(lane, { button: 0, clientX: 300, clientY: 3 });
    fireEvent.mouseUp(document, { clientX: 300, clientY: 3 });
    fireEvent.click(lane, { clientX: 300, clientY: 3 });
    await waitFor(() => expect(marked(container)).toEqual(all(1)));
    expect(trackSelected(container, 0)).toBe(true);
    // No point was added by it
    expect(lane.querySelectorAll('svg circle')).toHaveLength(0);
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(marked(container)).toEqual(all(-1)));
    // The track stays selected through Escape
    expect(trackSelected(container, 0)).toBe(true);
    fireEvent.click(rowMain(container, 0));
    await waitFor(() => expect(marked(container)).toEqual(all(0)));
    fireEvent.click(container.querySelector('[data-track-panel-index="1"]') as HTMLElement);
    await waitFor(() => expect(marked(container)).toEqual(all(-1)));
  });

  // "I'd also like to be able to press delete to delete the lane" → "Yes,
  // lane and points"
  it('Delete removes the selected lane from all three columns, the other lane and the track stay; Cmd+Z brings it back', async () => {
    const container = await setup();
    const counts = () => ({
      header: container.querySelectorAll('[data-track-row-with-lanes="0"] [data-track-lane-row]').length,
      canvas: container.querySelectorAll('[data-automation-lane][data-track-index="0"]').length,
      ruler: container.querySelectorAll('[data-ruler-lane]').length,
    });
    const params = () => Array.from(container.querySelectorAll('[data-track-row-with-lanes="0"] [data-automation-lane-param]')).map((el) => el.textContent);
    expect(counts()).toEqual({ header: 2, canvas: 2, ruler: 2 });
    fireEvent.click(rowMain(container, 0));
    await waitFor(() => expect(marked(container)).toEqual(all(0)));
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(counts()).toEqual({ header: 1, canvas: 1, ruler: 1 }));
    expect(params().join()).toContain('Pan');
    expect(params().join()).not.toContain('Volume');
    // The next lane takes the selection ("1. Moves to next lane"), and both
    // tracks are still there
    await waitFor(() => expect(marked(container)).toEqual(all(0)));
    expect(container.querySelectorAll('[data-track-panel-index]')).toHaveLength(2);
    // A HELD Delete removes one lane and nothing more: the key's repeats
    // do not walk on through the lanes and into the track
    fireEvent.keyDown(document.body, { key: 'Delete', repeat: true });
    fireEvent.keyDown(document.body, { key: 'Delete', repeat: true });
    await new Promise((r) => setTimeout(r, 50));
    expect(counts()).toEqual({ header: 1, canvas: 1, ruler: 1 });
    expect(container.querySelectorAll('[data-track-panel-index]')).toHaveLength(2);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await waitFor(() => expect(counts()).toEqual({ header: 2, canvas: 2, ruler: 2 }));
  });
});

// 2026-12-16, "let's look into clearing envelope points. That should be an
// action in the 3 dot menu as well as right clicking in the automation lane"
describe('clearing a lane\'s envelope points (2026-12-16)', () => {
  const setup = async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    await addTrackType(rendered.container, 'Mono');
    await addLane(rendered.container, 0, 'Volume');
    const container = rendered.container;
    const lane = container.querySelector('[data-automation-lane="volume"][data-track-index="0"]') as HTMLElement;
    const points = () => lane.querySelectorAll('svg circle').length;
    const addPoint = async (x: number) => {
      const editor = lane.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
      const height = parseFloat(lane.style.height) - 1;
      const zeroDbY = (height - 3) - ((60 / 72) ** 3) * (height - 3);
      const before = points();
      fireEvent.mouseDown(editor, { clientX: x, clientY: zeroDbY });
      fireEvent.mouseUp(document, { clientX: x, clientY: zeroDbY });
      await waitFor(() => expect(points()).toBeGreaterThan(before));
    };
    return { container, lane, points, addPoint };
  };
  const undo = () => fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', metaKey: true });

  it('the lane\'s ⋯ menu: dimmed on an empty line, clears every point, and one undo brings them back', async () => {
    const { container, points, addPoint } = await setup();
    const openMenu = () => fireEvent.click(container.querySelector('button[aria-label="Volume lane menu"]') as HTMLElement);
    openMenu();
    await waitFor(() => expect(menuItem(container, 'Clear envelope points').getAttribute('aria-disabled')).toBe('true'));
    fireEvent.keyDown(document, { key: 'Escape' });
    await addPoint(200);
    await addPoint(400);
    const withPoints = points();
    openMenu();
    await clickWhenReady(() => menuItem(container, 'Clear envelope points'));
    await waitFor(() => expect(points()).toBe(0));
    // The lane stays
    expect(container.querySelector('[data-automation-lane="volume"][data-track-index="0"]')).toBeTruthy();
    undo();
    await waitFor(() => expect(points()).toBe(withPoints));
  });

  it('a right-click in the lane opens its menu, adds no point, and Clear envelope points clears', async () => {
    const { container, lane, points, addPoint } = await setup();
    await addPoint(200);
    const withPoint = points();
    const editor = lane.querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    const height = parseFloat(lane.style.height) - 1;
    const zeroDbY = (height - 3) - ((60 / 72) ** 3) * (height - 3);
    // A real right-click is a press, a release and a contextmenu
    fireEvent.mouseDown(editor, { button: 2, clientX: 500, clientY: zeroDbY });
    fireEvent.mouseUp(document, { button: 2, clientX: 500, clientY: zeroDbY });
    fireEvent.contextMenu(editor, { clientX: 500, clientY: zeroDbY });
    expect(points()).toBe(withPoint);
    await clickWhenReady(() => menuItem(container, 'Clear envelope points'));
    await waitFor(() => expect(points()).toBe(0));
    // The canvas's own empty-space menu did not open behind it
    expect(document.querySelector('[data-canvas-menu]')).toBeNull();
  });
});

// 2026-12-15, "I should be able to reorder the automation lanes"
describe('reordering a track\'s automation lanes (2026-12-15)', () => {
  const orders = (container: HTMLElement) => ({
    header: Array.from(container.querySelectorAll('[data-track-row-with-lanes="0"] [data-automation-lane-header]')).map((h) => h.getAttribute('data-automation-lane-header')),
    canvas: Array.from(container.querySelectorAll('[data-automation-lane][data-track-index="0"]')).map((l) => l.getAttribute('data-automation-lane')),
    ruler: Array.from(container.querySelectorAll('[data-ruler-lane]')).map((r) => r.querySelector('[data-ruler-kind]')?.getAttribute('data-ruler-kind') ?? 'none'),
  });
  const all = (header: string[], ruler: string[]) => ({ header, canvas: header, ruler });
  const setup = async () => {
    const rendered = renderApp();
    await gotoProject(rendered);
    await addTrackType(rendered.container, 'Mono');
    await addLane(rendered.container, 0, 'Volume');
    await addLane(rendered.container, 0, 'Pan');
    await addLane(rendered.container, 0);
    expect(orders(rendered.container)).toEqual(all(['volume', 'pan', 'empty'], ['db', 'pan', 'none']));
    return rendered.container;
  };
  const undo = () => fireEvent.keyDown(document.body, { key: 'z', code: 'KeyZ', metaKey: true });

  it('Move lane down / up in a lane\'s menu reorders it in all three columns; the top lane cannot go up', async () => {
    const container = await setup();
    const laneMenu = (name: string) => container.querySelector(`[data-track-row-with-lanes="0"] button[aria-label="${name} lane menu"]`) as HTMLElement;
    fireEvent.click(laneMenu('Volume'));
    await waitFor(() => expect(menuItem(container, 'Move lane up').getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(menuItem(container, 'Move lane down'));
    await waitFor(() => expect(orders(container)).toEqual(all(['pan', 'volume', 'empty'], ['pan', 'db', 'none'])));
    fireEvent.click(laneMenu('Volume'));
    await clickWhenReady(() => menuItem(container, 'Move lane down'));
    await waitFor(() => expect(orders(container)).toEqual(all(['pan', 'empty', 'volume'], ['pan', 'none', 'db'])));
    fireEvent.click(laneMenu('Volume'));
    await waitFor(() => expect(menuItem(container, 'Move lane down').getAttribute('aria-disabled')).toBe('true'));
    fireEvent.click(menuItem(container, 'Move lane up'));
    await waitFor(() => expect(orders(container)).toEqual(all(['pan', 'volume', 'empty'], ['pan', 'db', 'none'])));
  });

  // 2026-12-16, "I don't want to drag the lane using the empty meter space…
  // Drag should happen in empty space. OR in grip icon that I'd like you to
  // place to the left of dropdown"
  it('a lane drags by the grip left of its dropdown, and never by the cell under the meter strip', async () => {
    const container = await setup();
    const row = () => container.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-row]') as HTMLElement;
    const grip = row().querySelector('[data-track-lane-grip]') as HTMLElement;
    expect(grip.nextElementSibling?.hasAttribute('data-automation-lane-param')).toBe(true);
    // The meter cell: no drag
    fireEvent.mouseDown(row().querySelector('[data-track-lane-strip]') as HTMLElement, { button: 0, clientY: 10 });
    fireEvent.mouseMove(document, { clientY: 300 });
    fireEvent.mouseUp(document);
    expect(orders(container).header).toEqual(['volume', 'pan', 'empty']);
    // The grip: the lane goes where the pointer is (jsdom: past every row)
    fireEvent.mouseDown(grip, { button: 0, clientY: 10 });
    fireEvent.mouseMove(document, { clientY: 300 });
    fireEvent.mouseUp(document);
    await waitFor(() => expect(orders(container)).toEqual(all(['pan', 'empty', 'volume'], ['pan', 'none', 'db'])));
  });

  it('dragging a lane\'s row reorders it in all three columns, and undo puts it back', async () => {
    const container = await setup();
    const row = container.querySelector('[data-track-row-with-lanes="0"] [data-track-lane-row] [data-track-lane-main]') as HTMLElement;
    // jsdom lays nothing out: every row's middle is at 0, so a pointer below
    // them all has passed every one — the lane goes to the end, in two reports
    fireEvent.mouseDown(row, { button: 0, clientY: 10 });
    fireEvent.mouseMove(document, { clientY: 300 });
    fireEvent.mouseMove(document, { clientY: 320 });
    fireEvent.mouseUp(document);
    await waitFor(() => expect(orders(container)).toEqual(all(['pan', 'empty', 'volume'], ['pan', 'none', 'db'])));
    undo();
    await waitFor(() => expect(orders(container)).toEqual(all(['volume', 'pan', 'empty'], ['db', 'pan', 'none'])));
  });
});

describe('automate a parameter from its effect\'s window (2026-12-15)', () => {
  it('a right-click on a Reverb knob › Automate gives its track a lane on that parameter; again shows it rather than make a second', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    // The track's Effects button opens the effects panel; its own "+ Effects"
    // opens the picker: Audacity ▸ Reverb
    fireEvent.click(Array.from(container.querySelectorAll<HTMLElement>('[data-track-panel-index="0"] button')).find((b) => b.textContent?.trim() === 'Effects')!);
    await waitFor(() => expect(container.querySelector('button[aria-label="Effects menu"]')).toBeTruthy());
    const byText = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item'))
      .find((el) => el.querySelector('.context-menu-item-label')?.textContent?.trim() === label);
    await clickWhenReady(() => {
      const add = container.querySelector<HTMLElement>('.effects-stack-header__add-button');
      if (!add) throw new Error('no add-effect button in the effects panel');
      return add;
    });
    await waitFor(() => expect(byText('Audacity')).toBeTruthy());
    fireEvent.mouseEnter(byText('Audacity')!);
    fireEvent.click(byText('Audacity')!);
    await clickWhenReady(() => {
      const reverb = byText('Reverb');
      if (!reverb) throw new Error('no Reverb in the effect picker');
      return reverb;
    });
    await clickWhenReady(() => {
      const name = container.querySelector<HTMLElement>('.effect-slot[aria-label="Reverb"] button[aria-label="Select effect"]');
      if (!name) throw new Error('no Reverb slot in the effects panel');
      return name;
    });
    await waitFor(() => expect(document.querySelector('[data-reverb-knob="wet"]')).toBeTruthy());
    const wetKnob = () => document.querySelector('[data-reverb-knob="wet"]') as HTMLElement;
    const menuLabels = () => Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);
    const lanes = () => Array.from(container.querySelectorAll('[data-automation-lane][data-track-index="0"]')).map((l) => l.getAttribute('data-automation-lane'));
    expect(lanes()).toEqual([]);

    fireEvent.contextMenu(wetKnob());
    await waitFor(() => expect(menuLabels()).toContain('Automate Wet/Dry'));
    fireEvent.click(Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Automate Wet/Dry'))!);
    await waitFor(() => expect(lanes()).toEqual(['fx:1:wet']));
    // The window is still open, and the knob now offers to show its lane
    expect(wetKnob()).toBeTruthy();
    fireEvent.contextMenu(wetKnob());
    await waitFor(() => expect(menuLabels()).toContain('Show Wet/Dry automation'));
    fireEvent.click(Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Show Wet/Dry automation'))!);
    await waitFor(() => expect(menuLabels()).not.toContain('Show Wet/Dry automation'));
    expect(lanes()).toEqual(['fx:1:wet']);
  });
});

describe('the master row', () => {
  const masterHeader = (c: HTMLElement) => c.querySelector('[data-master-header]');
  // The strip beside the header, and the master's Volume lane (2026-12-17:
  // none until Add volume automation)
  const masterLane = (c: HTMLElement) => c.querySelector('[data-master-body]');
  const volumeLane = (c: HTMLElement) => c.querySelector('[data-automation-lane="volume"][data-track-index="master"]') as HTMLElement | null;
  const masterMenuItem = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item'))
    .find((el) => el.querySelector('.context-menu-item-label')?.textContent?.trim() === label);
  const strip = (c: HTMLElement) => c.querySelector('[data-master-automation-strip]');

  it('Tracks › Show master track shows it under the tracks, and again hides it', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    expect(masterHeader(container)).toBeNull();
    await runFromPalette('Show master track');
    await waitFor(() => expect(masterHeader(container)).toBeTruthy());
    expect(masterLane(container)).toBeTruthy();
    // No automation until it is asked for: no volume line, no lanes
    expect(container.querySelector('[data-automation-lane][data-track-index="master"]')).toBeNull();
    expect(masterLane(container)!.querySelector('[data-automation-lane-editor]')).toBeNull();
    // Pinned under the scrolling list, not in it
    expect(masterHeader(container)!.closest('.track-control-side-panel__list')).toBeNull();
    expect(masterHeader(container)!.closest('.track-control-side-panel__footer')).toBeTruthy();
    await runFromPalette('Show master track');
    await waitFor(() => expect(masterHeader(container)).toBeNull());
    expect(masterLane(container)).toBeNull();
  });

  it('the Add new flyout\'s checkbox shows it and says whether it is shown', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    fireEvent.click(container.querySelector('.track-control-side-panel__header button') as HTMLElement);
    const box = await waitFor(() => {
      const el = container.querySelector('[data-show-master-track] input[type="checkbox"], [data-show-master-track] [role="checkbox"]');
      if (!el) throw new Error('no checkbox yet');
      return el as HTMLElement;
    });
    const checked = () => {
      const el = container.querySelector('[data-show-master-track] input[type="checkbox"], [data-show-master-track] [role="checkbox"]') as HTMLInputElement;
      return el.checked ?? el.getAttribute('aria-checked') === 'true';
    };
    expect(checked()).toBe(false);
    fireEvent.click(box);
    await waitFor(() => expect(masterHeader(container)).toBeTruthy());
    expect(checked()).toBe(true);
  });

  it('hidden with automation, a strip says so and shows it again', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await runFromPalette('Show master track');
    await waitFor(() => expect(masterLane(container)).toBeTruthy());
    expect(strip(container)).toBeNull();
    // The header's menu › Add volume automation: a Volume lane under it
    fireEvent.click(container.querySelector('[data-master-header] button[aria-label="Master menu"]') as HTMLElement);
    await waitFor(() => expect(masterMenuItem('Add volume automation')).toBeTruthy());
    fireEvent.click(masterMenuItem('Add volume automation')!);
    await waitFor(() => expect(volumeLane(container)).toBeTruthy());
    // The lane's row names it, in the header column
    expect(container.querySelector('[data-track-row-with-lanes="footer"] [data-automation-lane-param]')?.textContent).toContain('Volume');
    // No tool: a click on the lane's line adds a point
    const editor = await waitFor(() => {
      const el = volumeLane(container)!.querySelector('[data-automation-lane-editor] > div');
      if (!el) throw new Error('lane not editable yet');
      return el as HTMLElement;
    });
    const height = parseFloat(editor.style.height);
    const zeroDbY = (height - 3) - ((60 / 72) ** 3) * (height - 3);
    fireEvent.mouseDown(editor, { clientX: 300, clientY: zeroDbY });
    fireEvent.mouseUp(document, { clientX: 300, clientY: zeroDbY });
    await waitFor(() => expect(volumeLane(container)!.querySelectorAll('svg circle').length).toBeGreaterThan(0));
    // …and the menu now offers to show that lane, not add a second
    fireEvent.click(container.querySelector('[data-master-header] button[aria-label="Master menu"]') as HTMLElement);
    await waitFor(() => expect(masterMenuItem('Show volume automation')).toBeTruthy());
    expect(masterMenuItem('Add volume automation')).toBeUndefined();
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    // Hidden: no row, the strip instead
    await runFromPalette('Show master track');
    await waitFor(() => expect(strip(container)).toBeTruthy());
    expect(masterLane(container)).toBeNull();
    fireEvent.click(strip(container)!.querySelector('button') as HTMLElement);
    await waitFor(() => expect(masterHeader(container)).toBeTruthy());
  });

  // 2026-12-17: the autosave watched the master's volume points, height
  // and visibility alone, so a lane added on its own was never written
  it('a master lane added on its own is autosaved', async () => {
    const { getProjects, getProject } = await import('../utils/projectDatabase');
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await runFromPalette('Show master track');
    await waitFor(() => expect(masterHeader(container)).toBeTruthy());
    fireEvent.click(container.querySelector('[data-master-header] button[aria-label="Master menu"]') as HTMLElement);
    await waitFor(() => expect(masterMenuItem('Add automation lane')).toBeTruthy());
    fireEvent.click(masterMenuItem('Add automation lane')!);
    await waitFor(() => expect(container.querySelectorAll('[data-automation-lane][data-track-index="master"]')).toHaveLength(1));
    await waitFor(async () => {
      const stored = await Promise.all((await getProjects()).map((p) => getProject(p.id)));
      const lanes = stored.map((p) => (p?.data as { masterTrack?: { lanes?: unknown[] } } | undefined)?.masterTrack?.lanes ?? []);
      expect(lanes.some((l) => l.length === 1)).toBe(true);
    }, { timeout: 4000 });
  });

  it('is never a track: the track commands neither land on it nor count it', async () => {
    const rendered = renderApp();
    const { container, getByText } = rendered;
    await gotoProject(rendered);
    await generateTracks(container, getByText);
    const tracks = trackPanels(container).length;
    expect(tracks).toBeGreaterThan(1);
    await runFromPalette('Show master track');
    await waitFor(() => expect(masterHeader(container)).toBeTruthy());
    expect(container.querySelectorAll('[data-track-panel-index]').length).toBe(tracks);
    expect(masterHeader(container)!.closest('[data-track-panel-index]')).toBeNull();
    // Delete the last track: the master row stays
    fireEvent.click(trackMenuButton(container, tracks - 1));
    await clickWhenReady(() => menuItem(container, 'Delete'));
    const overlay = await waitFor(() => {
      const el = container.querySelector('.dialog-overlay');
      if (!el) throw new Error('delete-confirm dialog did not open');
      return el as HTMLElement;
    });
    fireEvent.click(within(overlay).getByText('Delete'));
    await waitFor(() => expect(trackPanels(container).length).toBe(tracks - 1));
    expect(masterHeader(container)).toBeTruthy();
  });
});

describe('the mixer\'s Master column is the master volume', () => {
  it('moves the master row\'s slider, and goes no higher than 0 dB', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await runFromPalette('Show master track');
    await waitFor(() => expect(container.querySelector('[data-master-header]')).toBeTruthy());
    // The master header carries the master volume
    const headerSlider = () => container.querySelector('[data-master-header] input[type="range"]') as HTMLInputElement;
    await waitFor(() => expect(headerSlider()).toBeTruthy());
    expect(headerSlider().value).toBe('100');
    openMixer();
    const fader = await waitFor(() => {
      const el = container.querySelector('[role="slider"][aria-label="Master volume"][aria-orientation="vertical"]');
      if (!el) throw new Error('mixer master fader not there yet');
      return el as HTMLElement;
    });
    expect(fader.getAttribute('aria-valuenow')).toBe('0');
    fireEvent.keyDown(fader, { key: 'End' });
    await waitFor(() => expect(headerSlider().value).toBe('0'));
    fireEvent.keyDown(fader, { key: 'Home' });
    await waitFor(() => expect(headerSlider().value).toBe('100'));
    expect(fader.getAttribute('aria-valuenow')).toBe('0');
  });
});

// 2026-12-16, "Have we done enough to weave this back into master track?
// The whole exercise was to explore how we'd deal with master effects" →
// "you tell me": the master row keeps its volume line as its body and takes
// LANES under it for its effects' parameters, as a track's lanes sit under
// its clips
describe('the master\'s automation lanes (2026-12-16)', () => {
  const byText = (label: string) => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item'))
    .find((el) => el.querySelector('.context-menu-item-label')?.textContent?.trim() === label);
  const menuLabels = () => Array.from(document.querySelectorAll('.context-menu-item-label')).map((l) => l.textContent);
  const wetKnob = () => document.querySelector('[data-reverb-knob="wet"]') as HTMLElement;
  const counts = (container: HTMLElement) => ({
    // Its effect lanes' rows, under its header
    header: container.querySelectorAll('[data-track-row-with-lanes="footer"] [data-track-lane-row]').length,
    canvas: container.querySelectorAll('[data-automation-lane][data-track-index="master"]').length,
    ruler: container.querySelectorAll('[data-master-ruler-lane]').length,
  });
  const headings = (container: HTMLElement) => ({
    header: container.querySelectorAll('[data-track-row-with-lanes="footer"] [data-track-lanes-heading]').length,
    canvas: container.querySelectorAll('[data-automation-lanes-heading][data-track-index="master"]').length,
    ruler: container.querySelectorAll('[data-master-ruler-lanes-heading]').length,
  });
  const each = (n: number) => ({ header: n, canvas: n, ruler: n });

  /** A project with one track, the master row shown, a Reverb on the master and its window open */
  const setup = async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await runFromPalette('Show master track');
    await waitFor(() => expect(container.querySelector('[data-master-header]')).toBeTruthy());
    // The master's fx button opens the effects panel; the MASTER section's
    // own add button (the second) opens the picker: Audacity ▸ Reverb
    fireEvent.click(Array.from(container.querySelectorAll<HTMLElement>('[data-master-header] button')).find((b) => b.textContent?.trim().toLowerCase() === 'fx')!);
    await waitFor(() => expect(container.querySelectorAll('.effects-stack-header__add-button').length).toBeGreaterThan(1));
    fireEvent.click(container.querySelectorAll<HTMLElement>('.effects-stack-header__add-button')[1]);
    await waitFor(() => expect(byText('Audacity')).toBeTruthy());
    fireEvent.mouseEnter(byText('Audacity')!);
    fireEvent.click(byText('Audacity')!);
    await clickWhenReady(() => {
      const reverb = byText('Reverb');
      if (!reverb) throw new Error('no Reverb in the effect picker');
      return reverb;
    });
    await clickWhenReady(() => {
      const name = container.querySelector<HTMLElement>('.effect-slot[aria-label="Reverb"] button[aria-label="Select effect"]');
      if (!name) throw new Error('no Reverb slot in the effects panel');
      return name;
    });
    await waitFor(() => expect(wetKnob()).toBeTruthy());
    return container;
  };

  it('a master Reverb\'s knob › Automate gives the master a lane under its row, in all three columns; the track gets none', async () => {
    const container = await setup();
    expect(counts(container)).toEqual(each(0));
    fireEvent.contextMenu(wetKnob());
    await waitFor(() => expect(menuLabels()).toContain('Automate Wet/Dry'));
    fireEvent.click(byText('Automate Wet/Dry')!);
    await waitFor(() => expect(counts(container)).toEqual(each(1)));
    // No "Automation" heading row under the master: its menu folds its lanes
    expect(headings(container)).toEqual(each(0));
    expect(container.querySelector('[data-automation-lane][data-track-index="master"]')?.getAttribute('data-automation-lane')).toBe('fx:1:wet');
    expect(container.querySelectorAll('[data-automation-lane][data-track-index="0"]')).toHaveLength(0);
    // No volume lane came with it: that one is asked for on its own
    expect(container.querySelector('[data-automation-lane="volume"][data-track-index="master"]')).toBeNull();
    // The lane names its parameter; the knob now offers to show the lane
    expect(container.querySelector('[data-track-row-with-lanes="footer"] [data-automation-lane-param]')?.textContent).toContain('Reverb: Wet/Dry');
    fireEvent.contextMenu(wetKnob());
    await waitFor(() => expect(menuLabels()).toContain('Show Wet/Dry automation'));
  });

  // 2026-12-17, "I like A, but the meter can be vertical like on other
  // track headers right?"
  it('the master is its own header pinned under the tracks: a divider in both columns, an empty strip beside it, and the divider drags it taller', async () => {
    const rendered = renderApp();
    const { container } = rendered;
    await gotoProject(rendered);
    await addTrackType(container, 'Mono');
    await runFromPalette('Show master track');
    await waitFor(() => expect(container.querySelector('[data-master-header]')).toBeTruthy());
    const header = () => container.querySelector('[data-master-header]') as HTMLElement;
    const before = (a: Element, b: Element) => !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
    // Under the track list, drawn as its own thing: no track card, a pair of meters
    expect(before(container.querySelector('.track-control-side-panel__list')!, header())).toBe(true);
    expect(header().querySelector('.track-control-panel')).toBeNull();
    expect(header().querySelector('[data-master-name]')?.textContent).toBe('Master');
    expect(header().querySelectorAll('[data-master-meter] .track-meter')).toHaveLength(2);
    // Beside it, at its height: an empty strip — no automation until asked for
    const line = () => container.querySelector('[data-master-body]') as HTMLElement;
    expect(line().querySelector('[data-automation-lane-editor]')).toBeNull();
    expect(header().style.height).toBe('64px');
    expect(line().style.height).toBe('64px');
    // A divider half in each column; with no lanes it resizes the master's own row
    const dividers = container.querySelectorAll('[data-master-divider]');
    expect(dividers).toHaveLength(2);
    fireEvent.mouseDown(dividers[1], { button: 0, clientY: 600 });
    fireEvent.mouseMove(document, { clientY: 560 });
    fireEvent.mouseUp(document);
    await waitFor(() => expect(header().style.height).toBe('104px'));
    expect(line().style.height).toBe('104px');
    fireEvent.doubleClick(dividers[0]);
    await waitFor(() => expect(header().style.height).toBe('64px'));
  });

  it('the master\'s lane lists its Volume and its effects\' parameters — no Pan — and is selected and deleted like a track\'s', async () => {
    const container = await setup();
    fireEvent.contextMenu(wetKnob());
    await waitFor(() => expect(menuLabels()).toContain('Automate Wet/Dry'));
    fireEvent.click(byText('Automate Wet/Dry')!);
    await waitFor(() => expect(counts(container)).toEqual(each(1)));
    const row = () => container.querySelector('[data-track-row-with-lanes="footer"] [data-track-lane-row]') as HTMLElement;
    fireEvent.click(row().querySelector('[data-automation-lane-param] .dropdown button') as HTMLElement);
    await waitFor(() => expect(document.querySelectorAll('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]').length).toBeGreaterThan(0));
    const options = Array.from(document.querySelectorAll('.dropdown__menu:not(.dropdown__menu--sub) > [role="option"]'))
      .map((o) => (o.querySelector('.dropdown__option-label')?.textContent ?? o.textContent)?.trim());
    expect(options).toEqual(['Volume', 'Reverb']);
    fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Escape' });
    // Select it by its row: marked in all three columns
    fireEvent.click(row().querySelector('[data-track-lane-main]') as HTMLElement);
    await waitFor(() => expect(row().hasAttribute('data-lane-selected')).toBe(true));
    expect(container.querySelector('[data-automation-lane][data-track-index="master"]')?.hasAttribute('data-lane-selected')).toBe(true);
    expect(container.querySelector('[data-master-ruler-lane]')?.hasAttribute('data-lane-selected')).toBe(true);
    // Delete takes the lane — and its heading row, its last — never the track
    const tracksBefore = trackPanels(container).length;
    fireEvent.keyDown(document.body, { key: 'Delete' });
    await waitFor(() => expect(counts(container)).toEqual(each(0)));
    expect(trackPanels(container)).toHaveLength(tracksBefore);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await waitFor(() => expect(counts(container)).toEqual(each(1)));
  });
});
