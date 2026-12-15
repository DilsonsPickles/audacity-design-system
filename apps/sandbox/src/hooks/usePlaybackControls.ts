import { recordingMeters } from '../utils/recordingMeterStore';
import { useState, useRef, useEffect, useCallback } from 'react';
import { createMeterBallistics, dbToMeterPercent, meterPercentToDb, type MeterBallistics } from '../utils/meterBallistics';
import { effectiveTrackMuted } from '../utils/trackFolders';
import { getAudioPlaybackManager, AudioPlaybackManager } from '@audacity-ui/audio';
import { VARISPEED_DEFAULT_SPEED, VARISPEED_MIN, VARISPEED_MAX, stepVarispeed, stepVarispeedJump, formatVarispeedPercent, announce } from '@audacity-ui/components';
import type { TracksState, TracksAction } from '../contexts/TracksContext';
import type { RecordingManager } from '../utils/RecordingManager';


/** One empty list, so a track with no Volume lane compares equal render to render */
const NO_POINTS: never[] = [];
export interface PlayOptions {
  /** Shift+Space: start playback exactly as normal play would (selection
   *  start when the playhead is inside the selection), but WITHOUT the
   *  selection end bound — keep playing past it. */
  ignoreSelectionEnd?: boolean;
  /** B (Play Selection): snap the playhead to the selection start and play
   *  the selected range regardless of where the playhead currently sits.
   *  No-op when there is no usable time selection. */
  snapToSelection?: boolean;
  /** X (Play/Stop and Set Cursor, Audacity heritage): stopping leaves the
   *  playhead where playback stopped instead of returning it to the
   *  playback-start marker. Starting plays exactly like Space. */
  keepCursorOnStop?: boolean;
  /** B (Play to Selection, AU3 heritage): play an explicit [start, end]
   *  range; the playhead returns to `returnTo` (the cursor position) when
   *  the range completes or playback is toggled off. Takes precedence over
   *  the selection-derived play paths. */
  playRange?: { start: number; end: number; returnTo: number };
}

export interface UsePlaybackControlsOptions {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
  recordingManagerRef: React.RefObject<RecordingManager | null>;
  scrollContainerRef: React.RefObject<HTMLDivElement | null>;
  pixelsPerSecond: number;
  updateDisplayWhilePlaying: boolean;
  pinnedPlayHead: boolean;
  isProgrammaticScrollRef: React.MutableRefObject<boolean>;
  /** Play-at-speed keeps the pitch (the preference, 2026-11-11) */
  preservePitch?: boolean;
}

export interface UsePlaybackControlsReturn {
  isPlaying: boolean;
  setIsPlaying: React.Dispatch<React.SetStateAction<boolean>>;
  handlePlay: (options?: PlayOptions) => Promise<void>;
  handleStop: () => Promise<void>;
  audioManagerRef: React.MutableRefObject<AudioPlaybackManager>;
  trackMeterLevels: Map<number, number>;
  /** The meters' held recent peaks (0–100), beside the levels (2026-11-04) */
  trackMeterPeaks: Map<number, number>;
  setTrackMeterLevels: React.Dispatch<React.SetStateAction<Map<number, number>>>;
  /** Master output meter level on a 0-100 scale (post-mix, post-volume). */
  masterMeterLevel: number;
  /** The master meter's held recent peak (0–100) */
  masterMeterPeak: number;
  /** Where the current playback run started (seconds), or null when no
   *  marker is active. Drawn as a ghost line on the canvas; toggling
   *  playback off returns the playhead here (Audacity behavior). */
  playbackStartTime: number | null;
  setPlaybackStartTime: React.Dispatch<React.SetStateAction<number | null>>;
  /** Play-at-speed (2026-10-07; one value since 2026-10-14): the speed the
   *  transport runs at, 1× = normal, pitch following (tape-style) */
  varispeed: number;
  /** DERIVED: the speed is not 1× — the timecode tints while it is */
  varispeedOn: boolean;
  /** Set the speed (slider, preset, typed value, wheel, arrows); 1× = off */
  setVarispeed: (speed: number) => void;
  /** The same as setVarispeed — the name the wheel's wiring uses */
  dialVarispeed: (speed: number) => void;
  /** The A/B: on → 1×; off → the last speed that was not 1× */
  setVarispeedOn: (on: boolean) => void;
  /** − / = : the speed a tenth slower (−1) or faster (+1); coarse (Shift):
   *  to the next round stop that way */
  stepPlaybackSpeed: (notches: number, fine?: boolean) => void;
  /** 0 : 100% ↔ the last speed that was not 100% */
  togglePlaybackSpeed: () => void;
}

/**
 * Hook for managing audio playback controls
 * Handles play/pause/stop transport, audio manager initialization,
 * clip reloading, and auto-scroll during playback
 */
export function usePlaybackControls(options: UsePlaybackControlsOptions): UsePlaybackControlsReturn {
  const {
    state,
    dispatch,
    recordingManagerRef,
    scrollContainerRef,
    pixelsPerSecond,
    updateDisplayWhilePlaying,
    pinnedPlayHead,
    isProgrammaticScrollRef,
    preservePitch = false,
  } = options;

  // Audio playback state
  const [isPlaying, setIsPlaying] = useState(false);
  const audioManagerRef = useRef(getAudioPlaybackManager());

  // Track meter levels during playback (trackIndex -> level 0-100)
  const [trackMeterLevels, setTrackMeterLevels] = useState<Map<number, number>>(new Map());
  // The meters' held recent peaks (trackIndex -> 0-100), beside the levels
  const [trackMeterPeaks, setTrackMeterPeaks] = useState<Map<number, number>>(new Map());
  // Master output meter — single post-mix level 0-100, and its held peak.
  const [masterMeterLevel, setMasterMeterLevel] = useState(0);
  const [masterMeterPeak, setMasterMeterPeak] = useState(0);
  // THE PLAYBACK METERS' BALLISTICS (2026-11-04): the engine hands each
  // frame's reading; the meters rise at once, fall at 60 dB/s and hold their
  // peak (utils/meterBallistics.ts), one instance per track and the master
  const trackBallisticsRef = useRef(new Map<number, MeterBallistics>());
  const masterBallisticsRef = useRef(createMeterBallistics());

  // Playback-start marker: set when playback begins, drawn as a ghost line
  // on the canvas; toggling playback off (Space / play button) returns the
  // playhead here and clears it.
  const [playbackStartTime, setPlaybackStartTime] = useState<number | null>(null);
  // PLAY-AT-SPEED IS ONE VALUE (2026-10-14, "the slider is popular because
  // we can say, if it's different… then it's on"): the speed the engine
  // runs at, 1× = normal. "On" is DERIVED — the speed is not 1× — not a
  // second switch (the chip model of 2026-10-07 kept a remembered speed
  // and a switch and the engine heard their product; "it's so unclear
  // what button is turning it on"). The "Speed" label's press is the A/B:
  // off 1× it goes back to 1×, at 1× it brings back the LAST speed that
  // was not 1× (half speed before any was set), so one press each way.
  const [varispeed, setVarispeedState] = useState(1);
  const lastVarispeedRef = useRef(VARISPEED_DEFAULT_SPEED);
  const varispeedRef = useRef(varispeed);
  useEffect(() => { varispeedRef.current = varispeed; }, [varispeed]);
  // THE MASTER VOLUME AUTOMATION (2026-12-15): the engine hears the curve
  // whether or not the master row is shown
  useEffect(() => {
    audioManagerRef.current.setMasterAutomation(state.masterEnvelope);
  }, [state.masterEnvelope]);
  // AUTOMATION LANES (2026-12-15): each track's Volume lane, by track index
  // — a hidden lane still plays. Sent only when a lane's points (or the
  // track order) change, never for any other track edit.
  const sentTrackAutomationRef = useRef<ReadonlyArray<unknown> | null>(null);
  useEffect(() => {
    const next = state.tracks.map((t) => t.automationLanes?.find((l) => l.param === 'volume')?.points ?? NO_POINTS);
    const prev = sentTrackAutomationRef.current;
    if (prev && prev.length === next.length && prev.every((p, i) => p === next[i])) return;
    sentTrackAutomationRef.current = next;
    audioManagerRef.current.setTrackAutomation(next);
  }, [state.tracks]);
  // The knob's pan as it turns, mid-play too (a reload waits for a stop)
  const sentPansRef = useRef<string>('');
  useEffect(() => {
    const pans = state.tracks.map((t) => t.pan ?? 0);
    const key = pans.join(',');
    if (key === sentPansRef.current) return;
    sentPansRef.current = key;
    pans.forEach((pan, index) => audioManagerRef.current.setTrackPan(index, pan));
  }, [state.tracks]);
  // …and each track's Pan lane, the same way
  const sentTrackPanRef = useRef<ReadonlyArray<unknown> | null>(null);
  useEffect(() => {
    const next = state.tracks.map((t) => t.automationLanes?.find((l) => l.param === 'pan')?.points ?? NO_POINTS);
    const prev = sentTrackPanRef.current;
    if (prev && prev.length === next.length && prev.every((p, i) => p === next[i])) return;
    sentTrackPanRef.current = next;
    audioManagerRef.current.setTrackPanAutomation(next);
  }, [state.tracks]);
  const setVarispeed = useCallback((speed: number) => {
    const clamped = Math.max(VARISPEED_MIN, Math.min(VARISPEED_MAX, speed));
    audioManagerRef.current.setVarispeed(clamped);
    const applied = audioManagerRef.current.getVarispeed();
    setVarispeedState(applied);
    // Mirrored at once, not only in the effect: a held key steps again
    // before the next render, and must step from where the last one landed
    varispeedRef.current = applied;
    if (Math.abs(applied - 1) >= 0.0005) lastVarispeedRef.current = applied;
  }, []);
  const varispeedOn = Math.abs(varispeed - 1) >= 0.0005;
  /** The wheel and the arrows turn the same value now — kept as a name for the host's wiring */
  const dialVarispeed = setVarispeed;
  const setVarispeedOn = useCallback((on: boolean) => setVarispeed(on ? lastVarispeedRef.current : 1), [setVarispeed]);
  // THE SPEED KEYS (2026-11-05, "add the three keys"): − slower, = faster,
  // a tenth per press on the tenths grid (the readout's own arrow step),
  // and 0 the A/B — off 100% it goes back to 100%, at 100% it brings back
  // the last speed that was not (half speed before any was set). They
  // work mid-play, as the slider does, and say the new speed to a screen
  // reader, since the keys can be pressed with the focus anywhere.
  // SINCE 2026-11-11 THE BARE KEYS JUMP ("can we make - and = shortcuts
  // make bigger jumps? Like 2x and 3x for = and 0.5 0.25 for -?"): to the
  // next stop that way, 25 · 50 · 100 · 200 · 300%; with Shift the step is
  // FINE — the tenth that was the bare keys' until then
  const stepPlaybackSpeed = useCallback((notches: number, fine = false) => {
    setVarispeed(fine
      ? stepVarispeed(varispeedRef.current, notches)
      : stepVarispeedJump(varispeedRef.current, notches > 0 ? 1 : -1));
    announce(`Speed ${formatVarispeedPercent(varispeedRef.current)}`);
  }, [setVarispeed]);
  const togglePlaybackSpeed = useCallback(() => {
    setVarispeedOn(Math.abs(varispeedRef.current - 1) < 0.0005);
    announce(`Speed ${formatVarispeedPercent(varispeedRef.current)}`);
  }, [setVarispeedOn]);

  // Ref-mirror (see CLAUDE.md): the playback-complete callback below is
  // registered once in the init effect but must read the live time
  // selection when selection playback finishes.
  const timeSelectionRef = useRef(state.timeSelection);
  useEffect(() => {
    timeSelectionRef.current = state.timeSelection;
  }, [state.timeSelection]);

  // B (playRange): where to park the playhead when the range finishes.
  // Set only by the playRange path, cleared by every other play/stop path,
  // and takes precedence over the selection-return in the complete callback.
  const rangeReturnRef = useRef<number | null>(null);

  // Initialize audio playback manager
  useEffect(() => {
    const audioManager = audioManagerRef.current;

    // Initialize Tone.js
    audioManager.initialize();

    // Set up position update callback to sync playhead with audio
    audioManager.setPositionUpdateCallback((position) => {
      dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: position });
    });

    // Set up meter update callback to display playback levels
    audioManager.setMeterUpdateCallback((trackIndex, level) => {
      let ballistics = trackBallisticsRef.current.get(trackIndex);
      if (!ballistics) { ballistics = createMeterBallistics(); trackBallisticsRef.current.set(trackIndex, ballistics); }
      const reading = ballistics.next(level <= 0 ? -Infinity : meterPercentToDb(level), performance.now());
      setTrackMeterLevels(prev => {
        const next = new Map(prev);
        next.set(trackIndex, dbToMeterPercent(reading.level));
        return next;
      });
      setTrackMeterPeaks(prev => {
        const next = new Map(prev);
        next.set(trackIndex, dbToMeterPercent(reading.peak));
        return next;
      });
    });

    // Master output meter — fires once per animation frame with the
    // post-mix level. Used by the master playback meter UI.
    audioManager.setMasterMeterUpdateCallback((level) => {
      const reading = masterBallisticsRef.current.next(level <= 0 ? -Infinity : meterPercentToDb(level), performance.now());
      setMasterMeterLevel(dbToMeterPercent(reading.level));
      setMasterMeterPeak(dbToMeterPercent(reading.peak));
    });

    // Selection playback finished (the manager auto-stopped at the
    // selection's end bound): reflect the stopped transport in React state
    // and return the playhead to the selection start, Audacity-style, so
    // play replays the same range.
    audioManager.setPlaybackCompleteCallback(() => {
      setIsPlaying(false);
      setPlaybackStartTime(null);
      // B (playRange) finished: return the playhead to the cursor it was
      // previewing toward — never to the selection start.
      const rangeReturn = rangeReturnRef.current;
      if (rangeReturn !== null) {
        rangeReturnRef.current = null;
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: rangeReturn });
        return;
      }
      const sel = timeSelectionRef.current;
      if (sel) {
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: sel.startTime });
      }
    });

    // Cleanup on unmount
    return () => {
      audioManager.cleanup();
    };
  }, [dispatch]);

  // Apply per-track gain/mute to the audio manager after loading clips
  const applyTrackGains = (audioManager: AudioPlaybackManager, tracks: TracksState['tracks']) => {
    tracks.forEach((track, index) => {
      if (track.type === 'label' || track.type === 'folder') return;
      // The knob's pan (2026-12-15 — the engine had no pan until the lanes)
      audioManager.setTrackPan(index, track.pan ?? 0);
      const gain = track.gain ?? -6;
      // Folder mute CASCADES to children (folders v1 — behaviour
      // ganging; the folder row itself carries no audio)
      if (effectiveTrackMuted(tracks, index)) {
        audioManager.setTrackMuted(index, true);
      } else {
        audioManager.setTrackGain(index, gain);
      }
    });
  };

  // Reload clips for playback whenever tracks change (but not during
  // playback/recording). Deliberately NOT keyed on playheadPosition:
  // loadClips schedules everything at absolute transport times regardless of
  // position.
  //
  // DEBOUNCED: drag interactions (clip trim/stretch, envelope edits)
  // dispatch per mousemove, and each tracks change used to tear down and
  // rebuild every Tone.Player mid-drag. The trailing debounce coalesces a
  // drag's dispatch stream into one reload after the edit settles. Because
  // handlePlay does NOT reload, it must FLUSH a pending reload before
  // play() so fresh edits are always audible — reloadNeededRef tracks
  // whether the players are stale, and flushPendingReload() (called from
  // handlePlay) performs the reload immediately and cancels the timer.
  const reloadNeededRef = useRef(false);
  const reloadTimerRef = useRef<number | null>(null);
  const RELOAD_DEBOUNCE_MS = 150;

  const performReload = () => {
    const audioManager = audioManagerRef.current;
    audioManager.loadClips(state.tracks);
    applyTrackGains(audioManager, state.tracks);
    reloadNeededRef.current = false;
  };
  // Ref-mirror (see CLAUDE.md): the flush runs from handlePlay and the
  // debounce timer; both must load the LATEST tracks, not a stale closure.
  const performReloadRef = useRef(performReload);
  performReloadRef.current = performReload;

  const flushPendingReload = () => {
    if (reloadTimerRef.current !== null) {
      clearTimeout(reloadTimerRef.current);
      reloadTimerRef.current = null;
    }
    if (reloadNeededRef.current) {
      performReloadRef.current();
    }
  };

  useEffect(() => {
    if (isPlaying || state.isRecording) return;
    reloadNeededRef.current = true;
    const handle = window.setTimeout(() => {
      reloadTimerRef.current = null;
      performReloadRef.current();
    }, RELOAD_DEBOUNCE_MS);
    reloadTimerRef.current = handle;
    return () => {
      clearTimeout(handle);
      if (reloadTimerRef.current === handle) reloadTimerRef.current = null;
    };
  }, [state.tracks, isPlaying, state.isRecording]);

  // PRESERVE PITCH (2026-11-11): the engine takes the preference at once;
  // when the player types change it needs the clips RELOADED — at once
  // when stopped, and mid-play by a pause, the reload and a resume from
  // where the audio was (a scheduled player cannot be swapped in place).
  useEffect(() => {
    const audioManager = audioManagerRef.current;
    if (!audioManager.setPreservePitch?.(preservePitch)) return;
    if (state.isRecording) { reloadNeededRef.current = true; return; }
    if (audioManager.getIsPlaying()) {
      const position = audioManager.getCurrentPosition();
      audioManager.pause();
      performReloadRef.current();
      void audioManager.play(position);
    } else {
      performReloadRef.current();
    }
    // Only the preference drives this; the reload reads the live tracks
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [preservePitch]);

  // Handle play/pause transport controls
  const handlePlay = async (options?: PlayOptions) => {
    const audioManager = audioManagerRef.current;

    // Use audio manager's state as source of truth, not React state
    if (audioManager.getIsPlaying()) {
      audioManager.pause();
      setIsPlaying(false);
      // Toggling playback off returns the playhead to where this run
      // started (the marked ghost line), then retires the marker.
      // X (keepCursorOnStop) skips the return — the playhead stays where
      // playback stopped ("set cursor") — but still retires the marker.
      // (Read from the closure, not a setState updater — updaters must be
      // pure, and dispatching inside one warns/misbehaves.)
      if (playbackStartTime !== null && !options?.keepCursorOnStop) {
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: playbackStartTime });
      }
      setPlaybackStartTime(null);
      rangeReturnRef.current = null;
    } else {
      // Players are loaded by the (debounced) tracks-change effect above
      // and are scheduled position-independently — but a pending debounced
      // reload must land before play so just-finished edits are audible.
      flushPendingReload();
      applyTrackGains(audioManager, state.tracks);
      rangeReturnRef.current = null;

      // B (Play to Selection, AU3 heritage): explicit range between the
      // mouse pointer and the cursor. The ghost marker sits on the cursor
      // (returnTo) so toggling playback off returns the playhead there,
      // and the complete callback does the same via rangeReturnRef.
      if (options?.playRange) {
        const { start, end, returnTo } = options.playRange;
        rangeReturnRef.current = returnTo;
        setPlaybackStartTime(returnTo);
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: start });
        await audioManager.play(start, end);
        setIsPlaying(true);
        return;
      }

      // With an active time selection, play ONLY the selected range: start
      // at its start, auto-stop at its end (the manager's playback-complete
      // callback then parks the playhead back on the selection start).
      //
      // The selection binds playback only while the playhead sits inside it
      // (inclusive edges). Moving the playhead OUT of the
      // selection is an explicit "play from here instead" gesture, so play
      // reverts to open-ended from the playhead.
      const sel = state.timeSelection;
      const hasRange = !!sel && sel.endTime - sel.startTime > 1e-6;

      // B (Play Selection): jump to the selection and play it, wherever
      // the playhead was. Without a selection the key does nothing.
      if (options?.snapToSelection) {
        if (!sel || !hasRange) return;
        dispatch({ type: 'SET_PLAYHEAD_POSITION', payload: sel.startTime });
        setPlaybackStartTime(sel.startTime);
        if (options.ignoreSelectionEnd) {
          await audioManager.play(sel.startTime);
        } else {
          await audioManager.play(sel.startTime, sel.endTime);
        }
        setIsPlaying(true);
        return;
      }

      const playheadInSelection = !!sel
        && state.playheadPosition >= sel.startTime
        && state.playheadPosition <= sel.endTime;
      if (sel && playheadInSelection && hasRange) {
        setPlaybackStartTime(sel.startTime);
        if (options?.ignoreSelectionEnd) {
          // Shift+Space: same start point, no end bound — play through.
          await audioManager.play(sel.startTime);
        } else {
          await audioManager.play(sel.startTime, sel.endTime);
        }
      } else {
        setPlaybackStartTime(state.playheadPosition);
        await audioManager.play(state.playheadPosition);
      }

      setIsPlaying(true);
    }
  };

  const handleStop = async () => {
    // Stop recording if active
    if (state.isRecording && recordingManagerRef.current) {
      // Whatever the stop throws, the app is no longer recording
      try {
        await recordingManagerRef.current.stopRecording();
      } finally {
        dispatch({ type: 'STOP_RECORDING' });
        recordingMeters.reset();
      }
    }

    // Stop playback
    const audioManager = audioManagerRef.current;
    audioManager.stop();
    setIsPlaying(false);
    setPlaybackStartTime(null);
    rangeReturnRef.current = null;
    setTrackMeterLevels(new Map()); // Reset all meter levels to 0
    setTrackMeterPeaks(new Map());
    trackBallisticsRef.current.forEach((b) => b.reset());
    masterBallisticsRef.current.reset();
    setMasterMeterPeak(0);
  };

  // Auto-scroll to keep playhead in view during playback — AND WHILE
  // RECORDING (2026-12-07, "while recording, if the playhead goes off the
  // screen, the viewport needs to update to follow it"): a recording moves
  // the playhead with nothing playing, so the view stayed where it was and
  // the clip grew out of sight. One rule for both, pinned or page turn
  const following = isPlaying || state.isRecording;
  useEffect(() => {
    // Only auto-scroll if playing or recording and "Update display while playing" is enabled
    if (!following || !updateDisplayWhilePlaying || !scrollContainerRef.current) return;

    const playheadPixelPosition = state.playheadPosition * pixelsPerSecond;
    const containerWidth = scrollContainerRef.current.clientWidth;
    const currentScrollX = scrollContainerRef.current.scrollLeft;

    if (pinnedPlayHead) {
      // Pinned playhead mode: keep playhead at center, scroll canvas continuously
      const centerPosition = containerWidth / 2;
      const targetScrollX = Math.max(0, playheadPixelPosition - centerPosition);

      // Only scroll if playhead has moved past center and scroll position needs updating
      if (playheadPixelPosition > centerPosition && Math.abs(currentScrollX - targetScrollX) > 1) {
        isProgrammaticScrollRef.current = true;
        scrollContainerRef.current.scrollLeft = targetScrollX;
        requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      }
    } else {
      // Page turn mode: playhead moves across screen, jumps when off screen
      // Check if playhead is off screen to the right
      if (playheadPixelPosition > currentScrollX + containerWidth) {
        // Page turn: scroll forward by one viewport width
        const newScrollX = currentScrollX + containerWidth;
        isProgrammaticScrollRef.current = true;
        scrollContainerRef.current.scrollLeft = newScrollX;
        requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      }
      // Check if playhead is off screen to the left
      else if (playheadPixelPosition < currentScrollX) {
        // Scroll to position playhead at 1/4 from the left edge
        const newScrollX = Math.max(0, playheadPixelPosition - containerWidth / 4);
        isProgrammaticScrollRef.current = true;
        scrollContainerRef.current.scrollLeft = newScrollX;
        requestAnimationFrame(() => {
          isProgrammaticScrollRef.current = false;
        });
      }
    }
  }, [state.playheadPosition, following, pixelsPerSecond, updateDisplayWhilePlaying, pinnedPlayHead]);

  return {
    isPlaying,
    setIsPlaying,
    handlePlay,
    handleStop,
    audioManagerRef,
    trackMeterLevels,
    trackMeterPeaks,
    setTrackMeterLevels,
    masterMeterLevel,
    masterMeterPeak,
    playbackStartTime,
    varispeed,
    varispeedOn,
    setVarispeed,
    dialVarispeed,
    setVarispeedOn,
    stepPlaybackSpeed,
    togglePlaybackSpeed,
    setPlaybackStartTime,
  };
}
