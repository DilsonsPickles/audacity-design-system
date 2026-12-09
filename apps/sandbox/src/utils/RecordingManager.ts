import * as Tone from 'tone';
import { createMeterBallistics, dbToMeterPercent, type MeterBallistics } from './meterBallistics';

// Window size used for the *live* recording RMS preview. Much smaller than
// the offline 2048 window so we can recompute incrementally on each tick
// without burning the main thread. The final RMS (computed once in
// onRecordingComplete) still uses the full 2048 window so the saved clip
// matches the rest of the app's visual style.
const LIVE_RMS_WINDOW = 256;
const LIVE_RMS_HALF = LIVE_RMS_WINDOW >> 1;
// Throttle the React dispatch — 15Hz is still smooth visually but halves
// the reducer/reconciler work versus the 30Hz capture rate.
const LIVE_DISPATCH_HZ = 15;
const LIVE_DISPATCH_INTERVAL_MS = 1000 / LIVE_DISPATCH_HZ;

export interface RecordingManagerCallbacks {
  /** level and the running max (0–100), and the recent peak the meters hold (0–100) */
  onMeterUpdate: (level: number, peak: number, recentPeak: number) => void;
  onRecordingComplete: (audioBuffer: AudioBuffer) => void;
  onPlayheadUpdate: (position: number) => void;
  onWaveformUpdate?: (waveformData: number[]) => void;
  onRecordingWaveformUpdate?: (waveformData: number[], waveformRms: number[], sampleRate: number) => void;
}

export class RecordingManager {
  private recorder: Tone.Recorder | null = null;
  private userMedia: Tone.UserMedia | null = null;
  // THE INPUT GAIN (2026-11-04, the toolbar's Microphone level flyout —
  // "Adjust the level of your OS configured microphone"): a browser cannot
  // set the OS input level, so the mic runs through this gain before the
  // meter, the waveform and the recorder — what the meter shows is what is
  // recorded. One microphone, so one value for every manager (`static`),
  // applied to any live one when it changes and to each new chain.
  private inputGain: Tone.Gain | null = null;
  // The meters' ballistics (utils/meterBallistics.ts): every reading of the
  // mic's meter goes through it, so the track meter and the flyout fall at
  // 60 dB/s and hold their peak instead of snapping frame to frame
  private ballistics: MeterBallistics = createMeterBallistics();
  private lastReading = { level: 0, peak: 0, recentPeak: 0 };

  /** The meter's reading right now, after the ballistics (0–100 each) */
  private readMeter(): { level: number; peak: number; recentPeak: number } {
    if (!this.waveform) return this.lastReading;
    const samples = this.waveform.getValue();
    let total = 0;
    for (let i = 0; i < samples.length; i++) total += samples[i] * samples[i];
    const rms = samples.length ? Math.sqrt(total / samples.length) : 0;
    const dbLevel = rms > 0 ? 20 * Math.log10(rms) : -Infinity;
    this.lastRawDb = dbLevel;
    const reading = this.ballistics.next(dbLevel, performance.now());
    this.watchForFeedback(performance.now());
    const level = dbToMeterPercent(reading.level);
    this.peakLevel = Math.max(this.peakLevel, level);
    this.lastReading = { level, peak: this.peakLevel, recentPeak: dbToMeterPercent(reading.peak) };
    return this.lastReading;
  }
  private static inputGainValue = 1;
  private static live = new Set<RecordingManager>();
  // THE CHOSEN INPUT DEVICE (2026-11-04, "make sure that the demo can
  // actually pick up machine's input/outputs"): Audio setup's pick was a
  // label the menu showed and nothing read — `open()` took no device, so
  // the OS default always recorded. Null = the system default. A change
  // reopens every live chain that is not recording.
  private static inputDeviceId: string | null = null;

  static setInputDevice(deviceId: string | null): void {
    RecordingManager.inputDeviceId = deviceId;
    for (const manager of RecordingManager.live) {
      if (manager.recorder) continue; // a recording keeps the device it started on
      manager.stopMonitoring();
      void manager.startMonitoring().catch(() => {});
    }
  }

  static getInputDevice(): string | null {
    return RecordingManager.inputDeviceId;
  }

  /** What to tell the user when the microphone could not be opened */
  static describeMicError(error: unknown): string {
    const name = error instanceof Error ? error.name : '';
    const message = error instanceof Error ? error.message : String(error ?? '');
    if (name === 'NotAllowedError' || name === 'SecurityError' || /denied|not allowed/i.test(message)) {
      return 'Microphone access was denied. Allow it for this app in System Settings › Privacy & Security › Microphone';
    }
    if (name === 'NotFoundError' || name === 'OverconstrainedError') {
      return RecordingManager.inputDeviceId
        ? 'The chosen microphone is not connected. Pick another in Audio setup'
        : 'No microphone was found. Connect one, then try again';
    }
    if (name === 'NotReadableError' || name === 'AbortError') {
      return 'The microphone is in use by another app';
    }
    return message || 'The microphone could not be opened';
  }
  // THE MIC'S TWO SETTINGS (2026-11-04, the Microphone level flyout's
  // checkboxes — the preferences `enableInputMonitoring` / `showMicMetering`):
  // INPUT MONITORING sends the mic, after the gain, to the speakers WHILE
  // RECORDING; with IDLE METERING off the mic reads as silence whenever it is
  // not recording (the track meter and the flyout alike). One microphone, so
  // static, like the gain.
  private static inputMonitoring = false;
  private static idleMetering = true;
  private monitoringToSpeakers = false;

  static setInputMonitoring(on: boolean): void {
    RecordingManager.inputMonitoring = on;
    for (const manager of RecordingManager.live) manager.syncSpeakerMonitoring();
  }

  static setIdleMetering(on: boolean): void {
    RecordingManager.idleMetering = on;
  }

  // INPUT MONITORING IS GUARDED (2026-11-04, "you almost just blew my ear
  // drums… It SCREAMED white noise distortion"): the mic routed to a
  // laptop's own speakers is a feedback loop that saturates in a fraction
  // of a second. Two guards, both CUT the route, turn the setting OFF and
  // tell the host (`onMonitoringCut`), so it cannot recur on the next
  // Record: (1) the route is REFUSED when the playback device is a
  // speaker — the output's label (the context's sinkId, or the default
  // output) matching /speaker/i; (2) while routed, a post-gain level at
  // or above FEEDBACK_DB for FEEDBACK_HOLD_MS is taken as feedback.
  private static onMonitoringCut: ((reason: 'speakers' | 'feedback') => void) | null = null;
  static setMonitoringCutHandler(handler: ((reason: 'speakers' | 'feedback') => void) | null): void {
    RecordingManager.onMonitoringCut = handler;
  }
  private static readonly FEEDBACK_DB = -3;
  private static readonly FEEDBACK_HOLD_MS = 150;
  private hotSince: number | null = null;
  private lastRawDb = -Infinity;

  private static cutMonitoring(reason: 'speakers' | 'feedback'): void {
    RecordingManager.inputMonitoring = false;
    for (const manager of RecordingManager.live) manager.disconnectSpeakers();
    RecordingManager.onMonitoringCut?.(reason);
  }

  private disconnectSpeakers(): void {
    if (!this.monitoringToSpeakers) return;
    this.monitoringToSpeakers = false;
    this.hotSince = null;
    try { this.inputGain?.disconnect(Tone.getDestination()); } catch { /* already gone */ }
  }

  /** Is the current playback device a speaker? Unknown (no labels, no
   *  enumerate) reads as "no" — headphones are the common case. */
  static async outputIsSpeakers(): Promise<boolean> {
    try {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) return false;
      const outputs = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'audiooutput');
      const sinkId = (Tone.getContext().rawContext as unknown as { sinkId?: string }).sinkId ?? ''; // justified: AudioContext.sinkId is Chromium-only and not in lib.dom
      const chosen = outputs.find((d) => d.deviceId === sinkId)
        ?? outputs.find((d) => d.deviceId === 'default')
        ?? outputs[0];
      return /speaker/i.test(chosen?.label ?? '');
    } catch {
      return false;
    }
  }

  /** Mic → speakers exactly while recording with input monitoring on —
   *  never to a speaker (the loop), see the guard above */
  private syncSpeakerMonitoring(): void {
    const want = RecordingManager.inputMonitoring && this.recorder !== null && this.inputGain !== null;
    if (!want) { this.disconnectSpeakers(); return; }
    if (this.monitoringToSpeakers) return;
    void RecordingManager.outputIsSpeakers().then((speakers) => {
      // The recording may have ended, or the setting gone, while we asked
      if (!RecordingManager.inputMonitoring || this.recorder === null || !this.inputGain) return;
      if (speakers) { RecordingManager.cutMonitoring('speakers'); return; }
      this.inputGain.connect(Tone.getDestination());
      this.monitoringToSpeakers = true;
      this.hotSince = null;
    });
  }

  /** A look inside every live manager — the dev shell's debugging door
   *  (`window.__RecordingManager.inspect()` in DEV), nothing in the app
   *  reads it */
  static inspect(): Array<{ monitoring: boolean; recording: boolean; routed: boolean; lastRawDb: number; hotSince: number | null; gain: number | null }> {
    return [...RecordingManager.live].map((m) => ({
      monitoring: m.isMonitoring, recording: m.recorder !== null, routed: m.monitoringToSpeakers,
      lastRawDb: m.lastRawDb, hotSince: m.hotSince, gain: m.inputGain ? m.inputGain.gain.value : null,
    }));
  }

  /** Guard (2): called with every meter reading while routed */
  private watchForFeedback(now: number): void {
    if (!this.monitoringToSpeakers) return;
    if (this.lastRawDb >= RecordingManager.FEEDBACK_DB) {
      if (this.hotSince === null) this.hotSince = now;
      else if (now - this.hotSince >= RecordingManager.FEEDBACK_HOLD_MS) RecordingManager.cutMonitoring('feedback');
    } else {
      this.hotSince = null;
    }
  }

  /** Set the microphone's input gain (linear, 1 = as the OS delivers it) */
  static setInputGain(value: number): void {
    RecordingManager.inputGainValue = value;
    for (const manager of RecordingManager.live) {
      if (manager.inputGain) manager.inputGain.gain.value = value;
    }
  }

  static getInputGain(): number {
    return RecordingManager.inputGainValue;
  }

  /** The input's current level in dB after the gain, or null while the mic is closed */
  getInputLevelDb(): number | null {
    if (!this.waveform) return null;
    if (!this.recorder && !RecordingManager.idleMetering) return null;
    // The meter loop's own reading, so the flyout and the track meter agree
    const { level } = this.readMeter();
    return level <= 0 ? -Infinity : (level / 100) * 60 - 60;
  }
  private waveform: Tone.Waveform | null = null;
  private meterUpdateInterval: number | null = null;
  private waveformUpdateInterval: number | null = null;
  private callbacks: RecordingManagerCallbacks;
  private peakLevel = 0;
  private recordingStartTime = 0;
  private recordingStartPosition = 0;
  private isMonitoring = false;
  // Bumped by every stop; see startMonitoring
  private startGeneration = 0;
  private recordedSamples: number[] = [];
  // Running RMS, length matches recordedSamples 1:1. Maintained
  // incrementally by appendRecordedChunk so we never re-process the full
  // buffer during a long recording.
  private recordedRms: number[] = [];
  // Wall-clock of the last React dispatch — used to throttle visual
  // updates to LIVE_DISPATCH_HZ without dropping incoming audio samples.
  private lastDispatchAt = 0;

  constructor(callbacks: RecordingManagerCallbacks) {
    this.callbacks = callbacks;
  }

  /**
   * Start monitoring microphone input (shows waveform but doesn't record)
   */
  async startMonitoring(): Promise<void> {
    if (this.isMonitoring) return;

    // A STOP CANCELS A START STILL IN FLIGHT (2026-12-09): opening the
    // microphone takes a moment, and a manager disposed in that moment
    // (React's StrictMode does it on every mount; any quick unmount can)
    // was "not monitoring yet", so its stop did nothing — and then the open
    // finished and the manager came alive with no one holding it: a second
    // open mic and a second 60-a-second meter loop for the page's life,
    // keeping everything its callbacks reach. Each stop bumps the
    // generation; a start that finds it changed gives its microphone back.
    const generation = this.startGeneration;
    const cancelled = () => generation !== this.startGeneration;

    try {
      // Request microphone access
      const userMedia = new Tone.UserMedia();
      this.userMedia = userMedia;
      try {
        await userMedia.open(RecordingManager.inputDeviceId ?? undefined);
      } catch (error) {
        userMedia.dispose();
        if (this.userMedia === userMedia) this.userMedia = null;
        throw error;
      }

      // Wait for mic to be ready
      if (!cancelled()) await new Promise(resolve => setTimeout(resolve, 100));
      if (cancelled()) {
        userMedia.close();
        userMedia.dispose();
        if (this.userMedia === userMedia) this.userMedia = null;
        return;
      }

      // The input gain sits first, so everything below hears it
      this.inputGain = new Tone.Gain(RecordingManager.inputGainValue);
      this.userMedia.connect(this.inputGain);

      // One 2048-sample waveform node (43 ms at 48 kHz) feeds BOTH the live
      // waveform and the level: Tone.Meter's 256-sample RMS twitched with
      // every frame of speech (2026-11-04, "it's SO jittery")
      this.waveform = new Tone.Waveform(2048);
      this.inputGain.connect(this.waveform);

      this.isMonitoring = true;
      RecordingManager.live.add(this);

      // Start meter updates
      this.runIdleMeterLoop();

      // Start waveform updates
      if (this.callbacks.onWaveformUpdate) {
        this.waveformUpdateInterval = window.setInterval(() => {
          if (this.waveform) {
            const dataArray = this.waveform.getValue();

            // Sample the data to get ~200 points for display
            const sampledData: number[] = [];
            const step = Math.floor(dataArray.length / 200);
            for (let i = 0; i < dataArray.length; i += step) {
              sampledData.push(dataArray[i]);
            }

            this.callbacks.onWaveformUpdate?.(sampledData);
          }
        }, 1000 / 30); // 30fps for waveform updates
      }
    } catch (error) {
      console.error('Failed to start monitoring:', error);
      throw error;
    }
  }

  /** The meter loop while NOT recording: the level alone, never the playhead */
  private runIdleMeterLoop(): void {
    if (this.meterUpdateInterval !== null) clearInterval(this.meterUpdateInterval);
    this.meterUpdateInterval = window.setInterval(() => {
      if (this.waveform) {
        // Not recording, and the mic is not metered then: report silence
        if (!RecordingManager.idleMetering) {
          this.peakLevel = 0;
          this.ballistics.reset();
          this.callbacks.onMeterUpdate(0, 0, 0);
          return;
        }
        const { level, peak, recentPeak } = this.readMeter();
        this.callbacks.onMeterUpdate(level, peak, recentPeak);
      }
    }, 1000 / 60);
  }

  /**
   * Append a fresh snapshot from the Tone.Waveform node to the running
   * buffers. Downsamples to keep the preview light, then extends the RMS
   * envelope only over the affected range — the previously-finalized RMS
   * values are not re-touched. Cost is O(chunk) per call rather than
   * O(total samples), which is what was killing recordings >30s.
   */
  private appendRecordedChunk(dataArray: Float32Array | number[]): void {
    const previousLength = this.recordedSamples.length;
    // Downsample by 4 (matches the pre-existing visual density).
    for (let i = 0; i < dataArray.length; i += 4) {
      this.recordedSamples.push(dataArray[i]);
    }
    const newLength = this.recordedSamples.length;
    if (newLength === previousLength) return;

    // The RMS window straddles each sample, so when we append new data
    // the last LIVE_RMS_HALF positions of the *previous* RMS need to be
    // re-computed too (their right halves now reach into the new audio).
    // Everything earlier than that is stable and doesn't change.
    const recomputeStart = Math.max(0, previousLength - LIVE_RMS_HALF);
    // Truncate the now-stale tail of recordedRms before re-extending.
    if (this.recordedRms.length > recomputeStart) {
      this.recordedRms.length = recomputeStart;
    }
    const samples = this.recordedSamples;
    for (let i = recomputeStart; i < newLength; i++) {
      const start = Math.max(0, i - LIVE_RMS_HALF);
      const end = Math.min(newLength, i + LIVE_RMS_HALF);
      let sumSquares = 0;
      let count = 0;
      for (let j = start; j < end; j++) {
        const s = samples[j];
        sumSquares += s * s;
        count++;
      }
      this.recordedRms.push(Math.sqrt(sumSquares / count));
    }
  }

  /**
   * Stop monitoring microphone input
   */
  stopMonitoring(): void {
    this.startGeneration++; // a start still opening the microphone is cancelled
    if (!this.isMonitoring) return;

    if (this.meterUpdateInterval !== null) {
      clearInterval(this.meterUpdateInterval);
      this.meterUpdateInterval = null;
    }

    if (this.waveformUpdateInterval !== null) {
      clearInterval(this.waveformUpdateInterval);
      this.waveformUpdateInterval = null;
    }

    if (this.waveform) {
      this.waveform.dispose();
      this.waveform = null;
    }

    if (this.userMedia) {
      this.userMedia.close();
      this.userMedia.dispose();
      this.userMedia = null;
    }

    if (this.inputGain) {
      this.disconnectSpeakers();
      this.inputGain.dispose();
      this.inputGain = null;
    }
    RecordingManager.live.delete(this);

    this.isMonitoring = false;
    this.peakLevel = 0;
  }

  async startRecording(startPosition: number = 0): Promise<void> {
    try {
      // If not already monitoring, start the mic
      if (!this.isMonitoring) {
        await this.startMonitoring();
        // Stopped while the microphone was opening: nothing to record with
        if (!this.isMonitoring) return;
      }

      // Reset recorded samples + RMS + dispatch throttle.
      this.recordedSamples = [];
      this.recordedRms = [];
      this.lastDispatchAt = 0;

      // Create recorder and connect it after the input gain
      if (this.userMedia) {
        this.recorder = new Tone.Recorder();
        (this.inputGain ?? this.userMedia).connect(this.recorder);

        // Start recording
        this.recorder.start();
        this.syncSpeakerMonitoring();

        // Live preview tick: pulls the latest Waveform-node snapshot,
        // appends it to the running buffer, and incrementally extends
        // the RMS envelope so visual updates stay O(chunk) instead of
        // O(total recording length).
        if (this.waveform && this.callbacks.onRecordingWaveformUpdate) {
          this.waveformUpdateInterval = window.setInterval(() => {
            if (!this.waveform) return;
            const dataArray = this.waveform.getValue();
            this.appendRecordedChunk(dataArray);

            // Throttle the actual React dispatch — capture continues at
            // 30Hz, but we only push fresh state to the renderer at
            // LIVE_DISPATCH_HZ. The clip's preview waveform doesn't need
            // more than ~15Hz to look continuous.
            const now = performance.now();
            if (now - this.lastDispatchAt < LIVE_DISPATCH_INTERVAL_MS) return;
            this.lastDispatchAt = now;

            const elapsedSeconds = (Date.now() - this.recordingStartTime) / 1000;
            // Duration is derived: samples.length / fakeRate = elapsed.
            const fakeSampleRate = this.recordedSamples.length / Math.max(0.001, elapsedSeconds);

            // slice() snapshots the references so React's reducer can
            // own its own copies (the recorder keeps mutating the
            // originals between dispatches).
            this.callbacks.onRecordingWaveformUpdate(
              this.recordedSamples.slice(),
              this.recordedRms.slice(),
              fakeSampleRate
            );
          }, 1000 / 30); // 30Hz capture; dispatch throttled above.
        }
      }

      // Reset peak level and recording start time
      this.peakLevel = 0;
      this.recordingStartTime = Date.now();
      this.recordingStartPosition = startPosition;

      // Update the meter interval to include playhead updates during recording
      if (this.meterUpdateInterval) {
        clearInterval(this.meterUpdateInterval);
      }

      this.meterUpdateInterval = window.setInterval(() => {
        if (this.waveform) {
          const { level, peak, recentPeak } = this.readMeter();

          // Calculate elapsed time and playhead position during recording
          const elapsedSeconds = (Date.now() - this.recordingStartTime) / 1000;
          const currentPosition = this.recordingStartPosition + elapsedSeconds;

          // Notify callbacks
          this.callbacks.onMeterUpdate(level, peak, recentPeak);
          this.callbacks.onPlayheadUpdate(currentPosition);
        }
      }, 1000 / 60);
    } catch (error) {
      console.error('Failed to start recording:', error);
      throw error;
    }
  }

  async stopRecording(): Promise<void> {
    try {
      // THE PLAYHEAD STOPS AT THE PRESS (2026-12-07, "when I stop the
      // recording the playhead always goes a bit further"): the recording
      // loop below moved the playhead by the wall clock until the recording
      // had been READ BACK and decoded, so it ran on past the clip's end —
      // further the longer the recording. Back to the monitoring loop, which
      // moves no playhead, before anything is awaited
      if (this.isMonitoring) this.runIdleMeterLoop();

      // Stop the waveform update interval
      if (this.waveformUpdateInterval) {
        clearInterval(this.waveformUpdateInterval);
        this.waveformUpdateInterval = null;
      }

      // Stop recording and get audio blob. The recorder is taken into a
      // LOCAL: onRecordingComplete may hand this manager to its host, which
      // disposes it (the post-recording restart) before this returns —
      // disposing `this.recorder` a second time threw, Stop's STOP_RECORDING
      // never ran, and the app stayed "recording" (2026-11-04, "nothing is
      // being recorded")
      const recorder = this.recorder;
      if (recorder) {
        try {
          const recording = await recorder.stop();

          // Convert blob to AudioBuffer
          const arrayBuffer = await recording.arrayBuffer();
          const audioBuffer = await Tone.getContext().rawContext.decodeAudioData(arrayBuffer);

          // Notify callback with audio buffer
          this.callbacks.onRecordingComplete(audioBuffer);
        } catch (recorderError) {
          // If recorder wasn't started, just skip the stop
          console.warn('Recorder stop failed (may not have been started):', recorderError);
        }

        if (this.recorder === recorder) {
          recorder.dispose();
          this.recorder = null;
        }
      }
      // Disposed while the recording was being read back: nothing to return to
      if (!this.isMonitoring) return;
      this.syncSpeakerMonitoring();

      // Clear recorded buffers + dispatch throttle.
      this.recordedSamples = [];
      this.recordedRms = [];
      this.lastDispatchAt = 0;

      this.peakLevel = 0;
    } catch (error) {
      console.error('Failed to stop recording:', error);
      throw error;
    }
  }

  getIsMonitoring(): boolean {
    return this.isMonitoring;
  }

  /**
   * Get list of available audio input devices
   */
  static async getAudioInputDevices(): Promise<MediaDeviceInfo[]> {
    try {
      // Request permission first by getting user media
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Now enumerate devices (will include labels after permission granted)
      const devices = await navigator.mediaDevices.enumerateDevices();

      // Stop the temporary stream
      stream.getTracks().forEach(track => track.stop());

      // Filter for audio input devices only
      return devices.filter(device => device.kind === 'audioinput');
    } catch (error) {
      console.error('Failed to enumerate audio devices:', error);
      return [];
    }
  }

  /**
   * Get list of available audio output devices
   */
  static async getAudioOutputDevices(): Promise<MediaDeviceInfo[]> {
    try {
      // Request permission first by getting user media
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });

      // Now enumerate devices (will include labels after permission granted)
      const devices = await navigator.mediaDevices.enumerateDevices();

      // Stop the temporary stream
      stream.getTracks().forEach(track => track.stop());

      // Filter for audio output devices only
      return devices.filter(device => device.kind === 'audiooutput');
    } catch (error) {
      console.error('Failed to enumerate audio devices:', error);
      return [];
    }
  }

  dispose(): void {
    this.stopMonitoring();

    if (this.recorder) {
      this.recorder.dispose();
      this.recorder = null;
    }
  }
}

// The dev shell's debugging door — see RecordingManager.inspect
if (import.meta.env.DEV && typeof window !== 'undefined') {
  (window as unknown as { __RecordingManager?: typeof RecordingManager }).__RecordingManager = RecordingManager; // justified: a DEV-only global for CDP / console inspection
}
