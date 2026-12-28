import * as Tone from 'tone';
import { mixRegion, mixOriginalRegion, clipRenderWindow, type RegionPart, type RegionSamples } from './regionMix';
import { masterGainAt, applyMasterAutomation, scheduleMasterGain, volumeLanePoints, type MasterPoint } from './masterAutomation';
import { panAt, schedulePan, scheduleLinearParam, type EffectParamAutomation } from './panAutomation';

/**
 * A LEVEL METER OVER A STEADY WINDOW (2026-11-04, "it's SO jittery"):
 * Tone.Meter analyses 256 samples — 5 ms at 48 kHz — so its RMS swung
 * with every frame of speech and the bars twitched. This one reads the
 * RMS of a 2048-sample window (43 ms), the smoothing and the fall left to
 * the host's ballistics. Chains inline like Tone.Meter (input → output),
 * `getValue()` is the level in dB (−Infinity for silence).
 */
export const LEVEL_METER_WINDOW = 2048;
export class LevelMeter extends Tone.Analyser {
  constructor() {
    super('waveform', LEVEL_METER_WINDOW);
  }

  getValue(): number { // justified: Analyser.getValue is typed Float32Array | Float32Array[]; this meter narrows it to one dB number
    const raw = super.getValue() as unknown as Float32Array | Float32Array[]; // justified: Tone's types — the analyser is single-channel here
    const samples = Array.isArray(raw) ? raw[0] : raw;
    if (!samples || samples.length === 0) return -Infinity;
    let total = 0;
    for (let i = 0; i < samples.length; i++) total += samples[i] * samples[i];
    const rms = Math.sqrt(total / samples.length);
    return rms > 0 ? 20 * Math.log10(rms) : -Infinity;
  }
}

/** What a spectrum tap listens to: the master output, or a track by index */
export type SpectrumTapSource = 'master' | number;

/** The samples a tap keeps: the largest window an analyser holds */
export const SPECTRUM_TAP_SIZE = 32768;

/** A live tap on the mix (see `AudioPlaybackManager.openSpectrumTap`) */
export interface SpectrumTap {
  sampleRate: number;
  /** fills `out` with the newest `out.length` samples (mono, oldest first) */
  read(out: Float32Array): void;
  close(): void;
}

interface SpectrumTapEntry {
  source: SpectrumTapSource;
  analyser: AnalyserNode;
  sink: GainNode;
  /** the node it is connected to, or null while there is no chain */
  from: Tone.ToneAudioNode | null;
}
import { applyEnvelopeToChannel, type EnvelopeGainPoint } from './envelopeGain';
import { disposeEndedSourcesPromptly } from './endedSourceDisposal';
import { applyGainSegmentsToChannel, computeClipGainSegments } from './crossfadeGain';
import audioBufferToWav from 'audiobuffer-to-wav';

/**
 * Audio playback manager using Tone.js
 * Handles playback of audio clips with envelope automation
 */
export class AudioPlaybackManager {
  private players: Map<string, Tone.Player | Tone.GrainPlayer> = new Map();
  private volumes: Map<string, Tone.Volume> = new Map();
  private audioBuffers: Map<string, AudioBuffer> = new Map();
  private meters: Map<number, LevelMeter> = new Map(); // Track index -> Meter
  private trackGains: Map<number, Tone.Gain> = new Map(); // Track index -> Gain node
  /** AUTOMATION LANES (2026-12-15): each track's Volume lane, after its gain */
  private trackAutomationGains: Map<number, Tone.Gain> = new Map();
  private trackPoints: MasterPoint[][] = [];
  /** Each track's panner (the engine had no pan before 2026-12-15): the
   *  knob's value, or the Pan lane's curve where it has points */
  private trackPanners: Map<number, Tone.Panner> = new Map();
  private trackPanPoints: MasterPoint[][] = [];
  private trackPanBase: number[] = [];
  private trackEffectChains: Map<number, Tone.ToneAudioNode[]> = new Map(); // Track index -> Effect chain
  private masterEffectChain: Tone.ToneAudioNode[] = []; // Master effects applied to all tracks
  private effectParamAutomation: EffectParamAutomation[] = []; // Automated parameters of the effects' nodes
  private frozenMeterLevels: Map<number, number> = new Map(); // Frozen levels for pause
  private isPlaying: boolean = false;
  private isPaused: boolean = false;
  // @ts-ignore - playbackPosition is used for tracking state
  private playbackPosition: number = 0;
  private pausedPosition: number | null = null; // Position where we paused
  private lastLoadedPosition: number = -1;
  private animationFrameId: number | null = null;
  private onPositionUpdate?: (position: number) => void;
  private onMeterUpdate?: (trackIndex: number, level: number) => void;
  // Dedicated master output meter that sees the summed signal of every
  // track on its way to the destination. Per-track meters historically
  // dropped to silence after the first audio buffer; this gives the
  // playback UI a reliable post-mix level reading.
  private masterMeter: LevelMeter | null = null;
  /**
   * THE MASTER GAIN (2026-12-15, the master row): every track passes
   * through it before the master meter, carrying the master volume × the
   * master volume automation (absolute project seconds, masterAutomation.ts)
   * — scheduled from the song position by replanMaster, on play, seek, a
   * speed change, each loop pass, and every change to either. The
   * Destination stays at 0 dB; the file preview takes the master volume
   * through previewGain, never the automation.
   */
  private masterGain: Tone.Gain | null = null;
  private previewGain: Tone.Gain | null = null;
  private masterVolume = 1;
  private masterPoints: MasterPoint[] = [];
  private onMasterMeterUpdate?: (level: number) => void;
  /** live spectrum taps, re-attached whenever the chain is rebuilt */
  private spectrumTaps = new Set<SpectrumTapEntry>();
  private loopEnabled: boolean = false;
  private loopStart: number | null = null;
  private loopEnd: number | null = null;
  /** ToneAudioBuffer cache so loadClips doesn't re-copy (and re-bake)
   *  every clip's channel data on every reload. Non-enveloped clips share
   *  one entry per SOURCE buffer (split siblings reuse it); enveloped
   *  clips get a per-clip entry keyed by clip id, invalidated when the
   *  envelope signature (points + visible duration) changes. Entries for
   *  deleted clips linger like audioBuffers entries do — same retention
   *  model, same magnitude. */
  private toneBufferCache = new Map<string, { sig: string; toneBuffer: Tone.ToneAudioBuffer }>();
  /** Mirrored copies of sources, for REVERSED clips (2026-10-07), by buffer key */
  private reversedBuffers = new Map<string, AudioBuffer>();

  /**
   * VARISPEED (2026-10-07): playback speed with the pitch following,
   * tape-style — 1 = as recorded. Implemented as TEMPO: the transport's
   * bpm is BASE_BPM × speed, so every scheduled start, stop and loop
   * point (held in TICKS — see songToTicks) arrives speed× sooner, and
   * every player's rate is its own × speed (a GrainPlayer also detunes
   * by the matching cents, so its pitch follows like a Player's). The
   * song position is read from ticks at BASE_BPM, never from
   * Transport.seconds (which is wall-clock elapsed), so the playhead
   * runs speed× faster and lands where the audio is.
   */
  private varispeed = 1;
  /**
   * PRESERVE PITCH (2026-11-11, the preference "Preserve pitch when playing
   * at speed", off by default — Audacity 3's tape-style is the default, as
   * Dan Fabulich's AU4 PR has it): while on, EVERY live player is a
   * GrainPlayer (near-transparent at 1×), whose playbackRate takes the
   * speed and whose detune is left alone, so the pitch holds. Every clip
   * being a GrainPlayer means a speed change never swaps a player type
   * mid-play; turning the preference itself over does, so the host
   * reloads the clips (pausing and resuming around it if playing).
   */
  private preservePitch = false;
  private static readonly BASE_BPM = 120;
  /** Each player's own rate and detune, before varispeed */
  private playerBase = new WeakMap<Tone.Player | Tone.GrainPlayer, { rate: number; detune: number }>();

  /** Song seconds → transport ticks at BASE_BPM: the tempo-independent
   *  address of a moment, so a schedule made at one speed is right at
   *  every other */
  private songToTicks(seconds: number): number {
    return Math.round(seconds * Tone.getTransport().PPQ * (AudioPlaybackManager.BASE_BPM / 60));
  }
  private ticksToSong(ticks: number): number {
    return ticks / Tone.getTransport().PPQ / (AudioPlaybackManager.BASE_BPM / 60);
  }
  /** A moment as a Tone Time string in ticks ("480i") */
  private atTicks(seconds: number): string {
    return `${this.songToTicks(seconds)}i`;
  }

  getVarispeed(): number {
    return this.varispeed;
  }

  /** Set the playback speed, 0.01–3 (AU3's SPEED_SLIDER range); takes
   *  effect at once, mid-play too */
  setVarispeed(speed: number): void {
    const next = Math.max(0.01, Math.min(3, Number.isFinite(speed) && speed > 0 ? speed : 1));
    this.varispeed = next;
    Tone.getTransport().bpm.value = AudioPlaybackManager.BASE_BPM * next;
    this.players.forEach((player) => this.applyVarispeed(player));
    this.replanMaster();
  }

  getPreservePitch(): boolean {
    return this.preservePitch;
  }

  /** Keep the pitch while playing at speed. Returns whether the clips must
   *  be RELOADED for it to take effect (the player types change); the
   *  live GrainPlayers' detune is updated at once either way. */
  setPreservePitch(preserve: boolean): boolean {
    if (this.preservePitch === preserve) return false;
    this.preservePitch = preserve;
    this.players.forEach((player) => this.applyVarispeed(player));
    return true;
  }

  private applyVarispeed(player: Tone.Player | Tone.GrainPlayer): void {
    const base = this.playerBase.get(player) ?? { rate: 1, detune: 0 };
    player.playbackRate = base.rate * this.varispeed;
    if (player instanceof Tone.GrainPlayer) {
      // The pitch follows the speed, as a plain Player's does — unless it
      // is preserved, when the rate alone stretches time
      player.detune = base.detune + (this.preservePitch ? 0 : 1200 * Math.log2(this.varispeed));
    }
  }

  /** The buffer a clip reads: the source, or — for a reversed clip —
   *  its mirror, built once per source and dropped when the source
   *  changes. The host keeps trimStart on the mirror, so offsets apply
   *  unchanged. */
  private playableBuffer(clip: any, buffer: AudioBuffer, bufferKey: string): { buffer: AudioBuffer; key: string } { // justified: the host's clip shape — pending audio-package sweep
    if (!clip.reversed) return { buffer, key: bufferKey };
    const key = `${bufferKey}:rev`;
    let mirrored = this.reversedBuffers.get(bufferKey);
    if (!mirrored || mirrored.length !== buffer.length || mirrored.numberOfChannels !== buffer.numberOfChannels) {
      mirrored = new AudioBuffer({ numberOfChannels: buffer.numberOfChannels, length: buffer.length, sampleRate: buffer.sampleRate });
      for (let ch = 0; ch < buffer.numberOfChannels; ch++) {
        const data = Float32Array.from(buffer.getChannelData(ch));
        data.reverse();
        mirrored.copyToChannel(data, ch);
      }
      this.reversedBuffers.set(bufferKey, mirrored);
    }
    return { buffer: mirrored, key };
  }

  /** When set, playback auto-stops as the transport reaches this time —
   *  used to play only a time selection. Cleared by pause()/stop().
   *  Ignored while the transport is looping (loop region wins). */
  private playbackEndTime: number | null = null;
  private onPlaybackComplete?: () => void;
  private midiSynths: Map<number, Tone.PolySynth> = new Map();
  private scheduledMidiEvents: number[] = [];

  constructor() {
    // Finished grain and player sources are disposed on a timer, not when
    // the page is next idle — it never is while audio plays, and they piled
    // up until the renderer ran out of memory (endedSourceDisposal.ts)
    disposeEndedSourcesPromptly();
    // Each loop pass hears the curve from the loop's start again
    Tone.getTransport().on('loop', (time: number) => {
      if (this.isPlaying && this.loopStart !== null) this.replanMaster(this.loopStart, time);
    });
  }

  /** The master volume automation: one line over the project, absolute seconds */
  setMasterAutomation(points: MasterPoint[]): void {
    this.masterPoints = points;
    this.replanMaster();
  }

  /**
   * Schedules the master gain from song time `from` (the transport's
   * position unless given) at context time `at` (now unless given): the
   * curve's ramps up to the loop's end while looping, else its last point,
   * each × the master volume, speed× sooner at a speed. Exponential ramps
   * between audible gains are the curve's own dB line; a ramp to or from
   * silence is linear in gain, as the curve is there.
   */
  private replanMaster(from?: number, at?: number): void {
    const param = this.masterGain?.gain;
    if (!param) return;
    const pos = from ?? (this.isPlaying ? this.ticksToSong(Tone.getTransport().ticks) : this.playbackPosition);
    const looping = Tone.getTransport().loop && this.loopEnd !== null && pos < this.loopEnd;
    const lastPoint = this.masterPoints.reduce((t, p) => Math.max(t, p.time), -Infinity);
    const when = at ?? Tone.now();
    scheduleMasterGain(param, {
      points: this.masterPoints,
      from: pos,
      to: looping ? this.loopEnd! : lastPoint,
      at: when,
      speed: this.varispeed,
      volume: this.masterVolume,
      playing: this.isPlaying,
    });
    // The tracks' Volume lanes, on the same clock (automation lanes, 2026-12-15)
    this.trackAutomationGains.forEach((gain, trackIndex) => {
      const points = this.trackPoints[trackIndex] ?? [];
      const last = points.reduce((t, p) => Math.max(t, p.time), -Infinity);
      scheduleMasterGain(gain.gain, {
        points,
        from: pos,
        to: looping ? this.loopEnd! : last,
        at: when,
        speed: this.varispeed,
        volume: 1,
        playing: this.isPlaying,
      });
    });
    for (const entry of this.effectParamAutomation) {
      const last = entry.points.reduce((t, p) => Math.max(t, p.time), -Infinity);
      scheduleLinearParam(entry.param, {
        points: entry.points,
        base: entry.base(),
        from: pos,
        to: looping ? this.loopEnd! : last,
        at: when,
        speed: this.varispeed,
        playing: this.isPlaying,
      }, entry.toParam);
    }
    this.trackPanners.forEach((panner, trackIndex) => {
      const points = this.trackPanPoints[trackIndex] ?? [];
      const last = points.reduce((t, p) => Math.max(t, p.time), -Infinity);
      schedulePan(panner.pan, {
        points,
        base: this.trackPanBase[trackIndex] ?? 0,
        from: pos,
        to: looping ? this.loopEnd! : last,
        at: when,
        speed: this.varispeed,
        playing: this.isPlaying,
      });
    });
  }

  /**
   * EFFECT PARAMETERS (2026-12-15): the automated parameters of the
   * effects' nodes — the host's whole list, each with its node's
   * parameter and its curve (empty = none, the parameter at its own
   * value). Scheduled with the gains and the panners, on the same clock.
   */
  setEffectParamAutomation(entries: EffectParamAutomation[]): void {
    this.effectParamAutomation = entries;
    this.replanMaster();
  }

  /** Each track's knob pan, −100…100 (the Pan lane wins where it has points) */
  setTrackPan(trackIndex: number, pan: number): void {
    this.trackPanBase[trackIndex] = pan;
    this.replanMaster();
  }

  /** AUTOMATION LANES (2026-12-15): each track's Pan lane points, by track
   *  index (empty = none); −100…100 in each point's `db` field */
  setTrackPanAutomation(points: MasterPoint[][]): void {
    this.trackPanPoints = points;
    this.replanMaster();
  }

  /** AUTOMATION LANES (2026-12-15): each track's Volume lane points, by track
   *  index (empty = none); absolute project seconds */
  setTrackAutomation(points: MasterPoint[][]): void {
    this.trackPoints = points;
    this.replanMaster();
  }

  /**
   * Initialize audio context (must be called after user interaction)
   */
  async initialize(): Promise<void> {
    await Tone.start();
    console.log('Tone.js initialized');
  }

  /**
   * Set master output volume (0 to 1, where 1 = 0dB)
   */
  setMasterVolume(volume: number): void {
    this.masterVolume = Math.max(0, volume);
    if (this.previewGain) this.previewGain.gain.value = this.masterVolume;
    this.replanMaster();
  }

  /**
   * Set the audio output device
   * @param deviceId - The device ID to route audio to, or null for default
   */
  async setAudioOutputDevice(deviceId: string | null): Promise<void> {
    try {
      const context = Tone.getContext().rawContext as any; // justified: rawContext not in Tone.js type stubs — pending audio-package sweep

      // Check if setSinkId is supported (Chrome/Edge)
      if (typeof context.setSinkId === 'function') {
        await context.setSinkId(deviceId || '');
        console.log('Audio output device set to:', deviceId || 'default');
      } else {
        console.warn('setSinkId is not supported in this browser');
        throw new Error('Audio output device selection is not supported in this browser');
      }
    } catch (error) {
      console.error('Failed to set audio output device:', error);
      throw error;
    }
  }

  /**
   * Generate a tone and return the audio buffer and waveform data
   */
  async generateTone(
    duration: number,
    frequency: number = 440,
    waveform: 'sine' | 'square' | 'sawtooth' | 'triangle' = 'sine',
    stereo: boolean = false
  ): Promise<{ buffer: AudioBuffer; waveformData: number[] | { left: number[]; right: number[] } }> {
    await Tone.start();

    // Create an offline context to render the tone
    const sampleRate = Tone.context.sampleRate;
    const numChannels = stereo ? 2 : 1;
    const offlineContext = new OfflineAudioContext(numChannels, duration * sampleRate, sampleRate);

    // Create oscillator
    const oscillator = offlineContext.createOscillator();
    oscillator.type = waveform;
    oscillator.frequency.value = frequency;

    // Create gain node for fade in/out
    const gainNode = offlineContext.createGain();
    gainNode.gain.setValueAtTime(0, 0);
    gainNode.gain.linearRampToValueAtTime(0.3, 0.01); // Fade in
    gainNode.gain.setValueAtTime(0.3, duration - 0.01);
    gainNode.gain.linearRampToValueAtTime(0, duration); // Fade out

    // Connect nodes
    oscillator.connect(gainNode);
    gainNode.connect(offlineContext.destination);

    // Start and stop
    oscillator.start(0);
    oscillator.stop(duration);

    // Render
    const buffer = await offlineContext.startRendering();

    // Generate waveform data for visualization
    if (stereo) {
      const leftChannelData = buffer.getChannelData(0);
      const rightChannelData = buffer.getChannelData(1);
      const samplesPerPixel = Math.floor(leftChannelData.length / (duration * 100)); // ~100 samples per second

      const waveformLeft: number[] = [];
      const waveformRight: number[] = [];

      for (let i = 0; i < leftChannelData.length; i += samplesPerPixel) {
        waveformLeft.push(leftChannelData[i]);
        waveformRight.push(rightChannelData[i]);
      }

      return { buffer, waveformData: { left: waveformLeft, right: waveformRight } };
    } else {
      const channelData = buffer.getChannelData(0);
      const waveformData: number[] = [];
      const samplesPerPixel = Math.floor(channelData.length / (duration * 100)); // ~100 samples per second

      for (let i = 0; i < channelData.length; i += samplesPerPixel) {
        waveformData.push(channelData[i]);
      }

      return { buffer, waveformData };
    }
  }

  /**
   * Add a clip with an audio buffer for playback
   */
  addClipBuffer(clipId: string | number, buffer: AudioBuffer): void {
    // A new/replaced source invalidates any cached ToneAudioBuffers built
    // from the previous content under this id.
    this.toneBufferCache.delete(`src:${String(clipId)}`);
    this.toneBufferCache.delete(`src:${String(clipId)}:rev`);
    this.toneBufferCache.delete(`clip:${String(clipId)}`);
    this.reversedBuffers.delete(String(clipId));
    this.audioBuffers.set(String(clipId), buffer);
  }

  /**
   * Get the audio buffer for a specific clip
   */
  getClipBuffer(clipId: string | number): AudioBuffer | undefined {
    return this.audioBuffers.get(String(clipId));
  }

  /**
   * Get all stored audio buffers as a Map (clipId -> AudioBuffer)
   */
  getAudioBuffers(): Map<string, AudioBuffer> {
    return this.audioBuffers;
  }

  /**
   * Export all audio buffers as WAV ArrayBuffers for persistence.
   * Returns a map of clipId -> WAV ArrayBuffer.
   */
  /** The ids of the clips whose audio is held */
  clipBufferIds(): string[] {
    return [...this.audioBuffers.keys()];
  }

  /** One clip's audio as a WAV — null when none is held under that id.
   *  (The recovery folder writes a new clip's audio once, 2026-12-09;
   *  exportBuffersAsWav encodes every clip of every open project.) */
  exportClipBufferAsWav(clipId: string | number): ArrayBuffer | null {
    const buffer = this.audioBuffers.get(String(clipId));
    return buffer ? audioBufferToWav(buffer) : null;
  }

  exportBuffersAsWav(): Map<string, ArrayBuffer> {
    const result = new Map<string, ArrayBuffer>();
    for (const [clipId, buffer] of this.audioBuffers) {
      result.set(clipId, audioBufferToWav(buffer));
    }
    return result;
  }

  /**
   * Import audio buffers from WAV ArrayBuffers (e.g. after loading from IndexedDB).
   * Decodes each WAV and registers it for playback.
   */
  async importBuffersFromWav(wavBuffers: Record<string, ArrayBuffer>): Promise<void> {
    await Tone.start();
    const ctx = Tone.getContext().rawContext;
    for (const [clipId, wavData] of Object.entries(wavBuffers)) {
      try {
        const audioBuffer = await ctx.decodeAudioData(wavData.slice(0));
        this.audioBuffers.set(clipId, audioBuffer);
      } catch (e) {
        console.warn(`Failed to decode audio for clip ${clipId}:`, e);
      }
    }
  }

  /**
   * Set the effect chain for a specific track
   */
  setTrackEffectChain(trackIndex: number, effects: Tone.ToneAudioNode[]): void {
    this.trackEffectChains.set(trackIndex, effects);
  }

  /**
   * Set the master effect chain applied to all tracks
   */
  setMasterEffectChain(effects: Tone.ToneAudioNode[]): void {
    this.masterEffectChain = effects;
  }

  /**
   * A LIVE TAP FOR THE SPECTRUM ANALYZER (2026-12-03): the samples passing
   * a point in the mix RIGHT NOW — the master output, or one track after
   * its fader and effects — for a host that draws them as they play. The
   * tap is a native AnalyserNode holding the last `SPECTRUM_TAP_SIZE`
   * samples; `read(out)` copies the newest `out.length` of them.
   *
   * It OUTLIVES A RELOAD: loadClips disposes and rebuilds every gain and
   * meter, so the manager keeps its taps and connects each to the new
   * chain when one is built — the handle the host holds stays good.
   * A tap ends in a silent gain to the destination, so the graph always
   * pulls it (a dead-end branch is what once starved the track meters).
   */
  openSpectrumTap(source: SpectrumTapSource): SpectrumTap {
    const raw = Tone.getContext().rawContext as unknown as AudioContext; // justified: Tone's context wrapper — the tap is a native node
    const analyser = raw.createAnalyser();
    analyser.fftSize = SPECTRUM_TAP_SIZE;
    analyser.smoothingTimeConstant = 0;
    const sink = raw.createGain();
    sink.gain.value = 0;
    analyser.connect(sink);
    sink.connect(raw.destination);
    const buffer = new Float32Array(SPECTRUM_TAP_SIZE);
    const entry: SpectrumTapEntry = { source, analyser, sink, from: null };
    this.spectrumTaps.add(entry);
    this.attachSpectrumTap(entry);
    return {
      sampleRate: raw.sampleRate,
      read: (out: Float32Array) => {
        analyser.getFloatTimeDomainData(buffer);
        const n = Math.min(out.length, buffer.length);
        out.set(buffer.subarray(buffer.length - n), out.length - n);
        if (n < out.length) out.fill(0, 0, out.length - n);
      },
      close: () => {
        this.detachSpectrumTap(entry);
        analyser.disconnect();
        sink.disconnect();
        this.spectrumTaps.delete(entry);
      },
    };
  }

  /** the node a tap listens to now: the master meter, or a track's own */
  private spectrumTapNode(source: SpectrumTapSource): Tone.ToneAudioNode | null {
    return source === 'master' ? this.masterMeter : this.meters.get(source) ?? null;
  }

  private detachSpectrumTap(entry: SpectrumTapEntry): void {
    if (!entry.from) return;
    try {
      Tone.disconnect(entry.from, entry.analyser);
    } catch {
      // the node was disposed with its chain: nothing left to disconnect
    }
    entry.from = null;
  }

  private attachSpectrumTap(entry: SpectrumTapEntry): void {
    const node = this.spectrumTapNode(entry.source);
    if (node === entry.from) return;
    this.detachSpectrumTap(entry);
    if (!node) return;
    Tone.connect(node, entry.analyser);
    entry.from = node;
  }

  /**
   * Load and schedule all clips for playback
   * Handles clips with deleted regions by creating multiple player instances per clip
   *
   * `startTime` no longer filters what gets scheduled: players are synced at
   * absolute transport times and Transport.schedule events before the start
   * position simply never fire, so everything is loaded position-independently.
   * That lets callers load once per tracks change instead of tearing down and
   * rebuilding every Tone.Player (and re-copying each clip's audio buffer) on
   * every playhead move. The parameter is kept for call-site compatibility and
   * recorded in `lastLoadedPosition` only.
   */
  /** A player for a clip's buffer: Tone.Player as ever — or, when the
   *  clip is pitched or time-stretched, a GrainPlayer, whose playbackRate
   *  stretches time WITHOUT moving pitch and whose detune moves pitch
   *  WITHOUT changing time (2026-10-02; until then the stretch was
   *  visual-only and pitch did not exist). start/offset/duration are the
   *  same on both. */
  // `live` = a playback player: play-at-speed applies to it. An EXPORT's
  // player is not live — the clip renders as it is, whatever the speed
  // (2026-11-11; until then the export took the varispeed too).
  private makePlayer(toneBuffer: Tone.ToneAudioBuffer, clip: any, trackGain: Tone.InputNode | undefined, live = true): Tone.Player | Tone.GrainPlayer { // justified: the host's clip shape — pending audio-package sweep
    const stretch = typeof clip.stretchFactor === 'number' && clip.stretchFactor > 0 ? clip.stretchFactor : 1;
    const semitones = typeof clip.pitchSemitones === 'number' && Number.isFinite(clip.pitchSemitones) ? clip.pitchSemitones : 0;
    const destination = trackGain || Tone.getDestination();
    if (stretch === 1 && semitones === 0 && !(live && this.preservePitch)) {
      const player = new Tone.Player(toneBuffer).connect(destination);
      this.playerBase.set(player, { rate: 1, detune: 0 });
      if (live) this.applyVarispeed(player);
      return player;
    }
    const grain = new Tone.GrainPlayer({
      url: toneBuffer,
      grainSize: 0.1,
      overlap: 0.05,
      playbackRate: 1 / stretch,
      detune: semitones * 100,
    });
    this.playerBase.set(grain, { rate: 1 / stretch, detune: semitones * 100 });
    if (live) this.applyVarispeed(grain);
    return grain.connect(destination);
  }

  loadClips(tracks: any[], startTime: number = 0): void { // justified: Track[] not imported into audio package — pending audio-package sweep
    // Clear existing players
    this.players.forEach(player => {
      player.unsync();
      player.dispose();
    });
    this.players.clear();

    // Clear and recreate track gain nodes and meters
    this.trackGains.forEach(gain => gain.dispose());
    this.trackAutomationGains.forEach(gain => gain.dispose());
    this.trackAutomationGains.clear();
    this.trackPanners.forEach(panner => panner.dispose());
    this.trackPanners.clear();
    this.meters.forEach(meter => meter.dispose());
    this.trackGains.clear();
    this.meters.clear();
    if (this.masterMeter) {
      this.masterMeter.dispose();
      this.masterMeter = null;
    }
    if (this.masterGain) {
      this.masterGain.dispose();
      this.masterGain = null;
    }

    // Rebuild a single master meter that all tracks pass through on the
    // way to the destination, so the playback UI can read a reliable
    // post-mix level. Default smoothing keeps it readable at 60 fps. The
    // master gain (volume × automation) sits before it, so it reads what
    // is heard.
    this.masterMeter = new LevelMeter();
    this.masterMeter.toDestination();
    // Built at the gain it should have now, not 1, so a rebuild mid-play
    // never plays a look-ahead's worth at full level
    const at = this.isPlaying ? this.ticksToSong(Tone.getTransport().ticks) : this.playbackPosition;
    this.masterGain = new Tone.Gain(this.masterVolume * masterGainAt(this.masterPoints, at));
    this.masterGain.connect(this.masterMeter);
    this.replanMaster();

    // Create gain nodes and meters for each track
    tracks.forEach((track, trackIndex) => {
      if (track.type !== 'label' && track.type !== 'folder') {
        const gain = new Tone.Gain(1);
        const meter = new LevelMeter();
        // The track's Volume lane, scheduled with the master's (replanMaster)
        const automationGain = new Tone.Gain(masterGainAt(this.trackPoints[trackIndex] ?? [], at));
        gain.connect(automationGain);
        this.trackAutomationGains.set(trackIndex, automationGain);
        // Then its pan: the knob's, or the Pan lane's at the position
        const panner = new Tone.Panner(Math.max(-1, Math.min(1, (panAt(this.trackPanPoints[trackIndex] ?? [], at) ?? this.trackPanBase[trackIndex] ?? 0) / 100)));
        automationGain.connect(panner);
        this.trackPanners.set(trackIndex, panner);

        // Connect through effect chain
        let lastNode: Tone.ToneAudioNode = panner;

        // Apply track-specific effects
        const trackEffects = this.trackEffectChains.get(trackIndex) || [];
        trackEffects.forEach(effect => {
          lastNode.connect(effect);
          lastNode = effect;
        });

        // Apply master effects (to all tracks)
        this.masterEffectChain.forEach(effect => {
          lastNode.connect(effect);
          lastNode = effect;
        });

        // Chain the per-track meter inline: lastNode → meter → masterMeter →
        // destination. Connecting the per-track meter as a dead-end branch
        // (no downstream) made Web Audio optimize it away after the first
        // buffer, so its getValue() collapsed to -∞. Threading it through
        // the master keeps signal flowing and the meter alive.
        lastNode.connect(meter);
        meter.connect(this.masterGain);

        this.trackGains.set(trackIndex, gain);
        this.meters.set(trackIndex, meter);
      }
    });

    // The tracks' Volume lanes have their gains now: schedule them
    this.replanMaster();

    // The chain is new: every live spectrum tap listens to it now (the
    // nodes they were on went with the old one)
    this.spectrumTaps.forEach((tap) => {
      tap.from = null;
      this.attachSpectrumTap(tap);
    });

    // Create players for all clips that have audio buffers
    tracks.forEach((track, trackIndex) => {
      // Overlapping clips (legal since 2026-09-21) crossfade at edges
      // and occlude under containment — per-clip gain segments derived
      // from this track's clip geometry, baked into the buffers below
      const trackGainSegments = computeClipGainSegments(track.clips);
      track.clips.forEach((clip: any) => { // justified: Clip type not imported into audio package — pending audio-package sweep
        // Split right-segments carry `sourceClipId` pointing back to the
        // original clip that owns the audio buffer. Fall back to id for
        // unsplit clips.
        let bufferKey = String(clip.sourceClipId ?? clip.id);
        let buffer = this.audioBuffers.get(bufferKey);
        // Fallback: if no buffer for this clip, search siblings on the
        // same track. Split right-segments share `waveform` array refs
        // with the original, so a strict identity match lets us locate
        // the source buffer even if `sourceClipId` wasn't set.
        if (!buffer && clip.waveform) {
          for (const sibling of track.clips) {
            if (sibling === clip) continue;
            if (sibling.waveform === clip.waveform) {
              const siblingKey = String(sibling.sourceClipId ?? sibling.id);
              const siblingBuffer = this.audioBuffers.get(siblingKey);
              if (siblingBuffer) {
                bufferKey = siblingKey;
                buffer = siblingBuffer;
                break;
              }
            }
          }
        }
        if (buffer) {
          // A reversed clip reads the source's mirror (2026-10-07)
          const playable = this.playableBuffer(clip, buffer, bufferKey);
          buffer = playable.buffer;
          bufferKey = playable.key;
          const trimStart = clip.trimStart || 0;
          const deletedRegions = clip.deletedRegions || [];

          // Clip gain: the envelope is baked into the ToneAudioBuffer each
          // player gets — baked audio survives every transport operation
          // (sync, seek, loop) with zero scheduling, and evaluation matches
          // the waveform renderer exactly (see envelopeGain.ts). Buffers are
          // CACHED so reloads (which fire on every tracks change) only pay
          // the copy/bake when the source or envelope actually changed.
          const envelopePoints = (clip.envelopePoints ?? []) as EnvelopeGainPoint[];
          const hasEnvelope = envelopePoints.length > 0;
          // Crossfade/occlusion gains bake the same way the envelope
          // does (crossfadeGain.ts) — per-clip buffer whenever either
          // applies, signed so geometry changes re-bake.
          const gainSegments = trackGainSegments.get(String(clip.id)) ?? [];
          const hasFades = gainSegments.length > 0;
          const cacheKey = hasEnvelope || hasFades ? `clip:${clip.id}` : `src:${bufferKey}`;
          const sig = hasEnvelope || hasFades
            ? `${JSON.stringify(envelopePoints)}|${clip.duration}|${JSON.stringify(gainSegments)}`
            : '';
          let cached = this.toneBufferCache.get(cacheKey);
          if (!cached || cached.sig !== sig) {
            let channelData: Float32Array = hasEnvelope
              ? applyEnvelopeToChannel(buffer.getChannelData(0), envelopePoints, buffer.sampleRate, clip.duration)
              : buffer.getChannelData(0);
            if (hasFades) {
              channelData = applyGainSegmentsToChannel(channelData, gainSegments, buffer.sampleRate);
            }
            cached = { sig, toneBuffer: Tone.ToneAudioBuffer.fromArray(channelData) };
            this.toneBufferCache.set(cacheKey, cached);
          }
          const clipToneBuffer = cached.toneBuffer;

          if (deletedRegions.length === 0) {
            // No deleted regions - create a single player for the entire clip
            const toneBuffer = clipToneBuffer;
            const trackGain = this.trackGains.get(trackIndex);
            const player = this.makePlayer(toneBuffer, clip, trackGain);

            // Sync player to transport and schedule it. The duration arg
            // is required so split segments only play their own slice —
            // otherwise the player runs to the end of the source buffer
            // and you hear the whole original clip even after a split.
            player.sync().start(this.atTicks(clip.start), trimStart, this.atTicks(clip.duration));

            this.players.set(String(clip.id), player);
          } else {
            // Clip has deleted regions - create multiple players for each segment
            const segments = this.calculateSegments(clip.duration, deletedRegions);

            segments.forEach((segment, segmentIndex) => {
              // Segments share the clip's cached buffer
              const toneBuffer = clipToneBuffer;
              const trackGain = this.trackGains.get(trackIndex);
              const player = this.makePlayer(toneBuffer, clip, trackGain);

              // Calculate timeline position for this segment
              const timelineStart = clip.start + segment.timelineOffset;

              // Calculate buffer offset (accounting for trimStart)
              const bufferOffset = trimStart + segment.sourceOffset;

              // Sync player to transport
              // The .sync() mechanism automatically handles the Transport position offset
              player.sync().start(this.atTicks(timelineStart), bufferOffset, this.atTicks(segment.duration));

              this.players.set(`${clip.id}_segment_${segmentIndex}`, player);
            });
          }
        }
      });
    });

    // Clear old MIDI events and synths
    this.scheduledMidiEvents.forEach(id => Tone.getTransport().clear(id));
    this.scheduledMidiEvents = [];
    this.midiSynths.forEach(s => s.dispose());
    this.midiSynths.clear();

    // Schedule MIDI notes
    tracks.forEach((track: any, trackIndex: number) => { // justified: Track type not imported into audio package — pending audio-package sweep
      if (track.type !== 'midi' || !track.midiClips) return;
      const trackGain = this.trackGains.get(trackIndex);
      if (!trackGain) return;

      // Create PolySynth with FMSynth for electric piano character
      const synth = new Tone.PolySynth(Tone.FMSynth, {
        maxPolyphony: 32,
        voice: Tone.FMSynth,
        options: {
          modulationIndex: 3,
          envelope: { attack: 0.01, decay: 0.2, sustain: 0.3, release: 0.4 },
        },
      } as any).connect(trackGain); // justified: Tone.js PolySynth options shape not fully typed — pending audio-package sweep
      this.midiSynths.set(trackIndex, synth);

      track.midiClips.forEach((clip: any) => { // justified: MidiClip type not imported into audio package — pending audio-package sweep
        if (!clip.notes) return;
        const clipEnd = clip.start + clip.duration;
        clip.notes.forEach((note: any) => { // justified: MidiNote type not imported into audio package — pending audio-package sweep
          const absTime = clip.start + note.startTime;
          if (absTime >= clipEnd || absTime < clip.start) return; // skip notes outside clip boundaries
          const freq = Tone.Frequency(note.pitch, 'midi').toFrequency();
          const velocity = note.velocity / 127;
          const eventId = Tone.getTransport().schedule((time: number) => {
            synth.triggerAttackRelease(freq, note.duration, time, velocity);
          }, this.atTicks(absTime));
          this.scheduledMidiEvents.push(eventId);
        });
      });
    });

    // Track the position we loaded clips for
    this.lastLoadedPosition = startTime;
  }

  /**
   * Calculate playback segments for a clip with deleted regions
   * Returns segments with timeline offsets (where they appear in the clip)
   * and source offsets (where to read from in the original audio buffer)
   */
  private calculateSegments(
    clipDuration: number,
    deletedRegions: Array<{ startTime: number; duration: number }>
  ): Array<{ timelineOffset: number; sourceOffset: number; duration: number }> {
    const segments: Array<{ timelineOffset: number; sourceOffset: number; duration: number }> = [];

    let currentTimelinePos = 0; // Position in the visible timeline
    let currentSourcePos = 0;   // Position in the original audio source

    // Sort deleted regions by start time
    const sortedDeleted = [...deletedRegions].sort((a, b) => a.startTime - b.startTime);

    sortedDeleted.forEach(deleted => {
      // Add segment before this deletion (if any)
      const segmentDuration = deleted.startTime - currentSourcePos;
      if (segmentDuration > 0) {
        segments.push({
          timelineOffset: currentTimelinePos,
          sourceOffset: currentSourcePos,
          duration: segmentDuration
        });
        currentTimelinePos += segmentDuration;
      }

      // Skip over the deleted region in the source
      currentSourcePos = deleted.startTime + deleted.duration;
    });

    // Add final segment after last deletion (if any)
    // Calculate full source duration by adding back all deleted time
    const totalDeletedDuration = sortedDeleted.reduce((sum, d) => sum + d.duration, 0);
    const fullSourceDuration = clipDuration + totalDeletedDuration;
    const finalSegmentDuration = fullSourceDuration - currentSourcePos;

    if (finalSegmentDuration > 0) {
      segments.push({
        timelineOffset: currentTimelinePos,
        sourceOffset: currentSourcePos,
        duration: finalSegmentDuration
      });
    }

    return segments;
  }

  /**
   * Start playback from specified position (or current position if not specified).
   * When `endTime` is given, playback auto-stops as the transport reaches it
   * (selection playback) and the playback-complete callback fires — unless
   * the transport is looping, in which case the loop region takes precedence.
   */
  async play(startTime?: number, endTime?: number): Promise<void> {
    if (this.isPlaying) return;

    await Tone.start(); // Ensure audio context is started
    this.isPlaying = true;
    this.isPaused = false;
    this.pausedPosition = null; // Clear paused position
    this.playbackEndTime = endTime ?? null;
    this.frozenMeterLevels.clear(); // Clear frozen levels when playing

    // If start time is provided, seek to that position first
    if (startTime !== undefined) {
      Tone.getTransport().ticks = this.songToTicks(startTime);
      this.playbackPosition = startTime;
    }

    // Start Tone.js transport from the current position (set above in
    // ticks, so it is right at any varispeed)
    Tone.getTransport().start('+0');
    this.replanMaster(this.ticksToSong(Tone.getTransport().ticks));

    // Start animation loop for position updates
    this.startPositionTracking();
  }

  /**
   * Pause playback
   */
  pause(): void {
    if (!this.isPlaying) return;

    // Use the last tracked playback position instead of querying Transport
    // because Transport.seconds can be unreliable during state transitions
    const currentPosition = this.playbackPosition;

    // Stop position tracking
    this.stopPositionTracking();

    // Pause transport
    Tone.getTransport().pause();

    // Store the paused position
    this.pausedPosition = currentPosition;

    // Send final position update
    if (this.onPositionUpdate) {
      this.onPositionUpdate(currentPosition);
    }

    // Capture current meter levels before pausing
    this.frozenMeterLevels.clear();
    this.meters.forEach((meter, trackIndex) => {
      const dbValue = meter.getValue();
      const linearValue = typeof dbValue === 'number'
        ? Math.max(0, Math.min(100, ((dbValue + 60) / 60) * 100))
        : 0;
      this.frozenMeterLevels.set(trackIndex, linearValue);
    });

    // Send one final meter update with frozen values
    if (this.onMeterUpdate) {
      this.frozenMeterLevels.forEach((level, trackIndex) => {
        this.onMeterUpdate!(trackIndex, level);
      });
    }

    this.isPlaying = false;
    this.isPaused = true;
    this.playbackEndTime = null;
    this.replanMaster(currentPosition);
  }

  /**
   * Stop playback and reset position
   */
  stop(): void {
    this.pause();
    this.isPaused = false;
    this.frozenMeterLevels.clear(); // Clear frozen levels on stop
    this.playbackPosition = 0;
    Tone.getTransport().stop();
    Tone.getTransport().position = 0;

    if (this.onPositionUpdate) {
      this.onPositionUpdate(0);
    }

    // Reset meters to 0 on stop
    if (this.onMeterUpdate) {
      this.meters.forEach((_, trackIndex) => {
        this.onMeterUpdate!(trackIndex, 0);
      });
    }
  }

  /**
   * Seek to a specific time position
   */
  seek(timeInSeconds: number): void {
    this.playbackPosition = timeInSeconds;
    Tone.getTransport().ticks = this.songToTicks(timeInSeconds);
    this.replanMaster(timeInSeconds);

    // Update paused position if we're paused
    if (this.isPaused) {
      this.pausedPosition = timeInSeconds;
    }

    if (this.onPositionUpdate) {
      this.onPositionUpdate(timeInSeconds);
    }
  }

  /**
   * Set callback for playback position updates
   */
  setPositionUpdateCallback(callback: (position: number) => void): void {
    this.onPositionUpdate = callback;
  }

  /**
   * Called when bounded (selection) playback reaches its end time and stops
   * itself. Not called for pause/stop initiated by the user.
   */
  setPlaybackCompleteCallback(callback: () => void): void {
    this.onPlaybackComplete = callback;
  }

  /**
   * Set callback for meter level updates
   */
  setMeterUpdateCallback(callback: (trackIndex: number, level: number) => void): void {
    this.onMeterUpdate = callback;
  }

  /**
   * Set callback for master output meter updates. Level is the post-mix
   * signal level on a 0-100 scale (where 100 ≈ 0 dB FS).
   */
  setMasterMeterUpdateCallback(callback: (level: number) => void): void {
    this.onMasterMeterUpdate = callback;
  }

  /**
   * Set the gain for a specific track in dB.
   * This affects both the audible output and the meter reading.
   */
  setTrackGain(trackIndex: number, gainDb: number): void {
    const gainNode = this.trackGains.get(trackIndex);
    if (!gainNode) return;
    const linear = gainDb <= -60 ? 0 : Math.pow(10, gainDb / 20);
    gainNode.gain.value = linear;
  }

  /**
   * Mute or unmute a specific track.
   */
  setTrackMuted(trackIndex: number, muted: boolean): void {
    const gainNode = this.trackGains.get(trackIndex);
    if (!gainNode) return;
    if (muted) {
      gainNode.gain.value = 0;
    }
  }

  /**
   * Get current playback position in seconds
   */
  getCurrentPosition(): number {
    return this.ticksToSong(Tone.getTransport().ticks);
  }

  /**
   * Check if currently playing
   */
  getIsPlaying(): boolean {
    return this.isPlaying;
  }

  /**
   * Check if currently paused
   */
  getIsPaused(): boolean {
    return this.isPaused;
  }

  /**
   * Get the position where playback was paused (or null if not paused)
   */
  getPausedPosition(): number | null {
    return this.pausedPosition;
  }

  /**
   * Start tracking playback position
   */
  private startPositionTracking(): void {
    const updatePosition = () => {
      if (!this.isPlaying) return;

      const currentTime = this.ticksToSong(Tone.getTransport().ticks);
      this.playbackPosition = currentTime;

      // Selection playback: stop at the end bound (loop region wins if the
      // transport is looping). pause() clears playbackEndTime, so capture
      // it first for the final clamped position report.
      if (this.playbackEndTime !== null && !Tone.getTransport().loop
        && currentTime >= this.playbackEndTime) {
        const endTime = this.playbackEndTime;
        this.playbackPosition = endTime;
        this.pause();
        if (this.onPositionUpdate) {
          this.onPositionUpdate(endTime);
        }
        if (this.onPlaybackComplete) {
          this.onPlaybackComplete();
        }
        return;
      }

      if (this.onPositionUpdate) {
        this.onPositionUpdate(currentTime);
      }

      // Update meters for each track
      if (this.onMeterUpdate) {
        this.meters.forEach((meter, trackIndex) => {
          // Get dB value and convert to 0-100 scale
          // Tone.Meter.getValue() returns number (mono) or number[] (multi-channel)
          const raw = meter.getValue();
          const dbValue = typeof raw === 'number'
            ? raw
            : Array.isArray(raw) && raw.length > 0
              ? Math.max(...raw) // Use peak across channels
              : -Infinity;
          // Convert dB to linear scale: -60dB or less = 0, 0dB = 100
          const linearValue = Math.max(0, Math.min(100, ((dbValue + 60) / 60) * 100));
          this.onMeterUpdate(trackIndex, linearValue);
        });
      }

      // Master output meter — taps the summed signal of all tracks.
      if (this.onMasterMeterUpdate && this.masterMeter) {
        const raw = this.masterMeter.getValue();
        const dbValue = typeof raw === 'number'
          ? raw
          : Array.isArray(raw) && raw.length > 0
            ? Math.max(...raw)
            : -Infinity;
        const linearValue = Math.max(0, Math.min(100, ((dbValue + 60) / 60) * 100));
        this.onMasterMeterUpdate(linearValue);
      }

      this.animationFrameId = requestAnimationFrame(updatePosition);
    };

    updatePosition();
  }

  /**
   * Stop tracking playback position
   */
  private stopPositionTracking(): void {
    if (this.animationFrameId !== null) {
      cancelAnimationFrame(this.animationFrameId);
      this.animationFrameId = null;
    }
  }

  /**
   * THE FILES PANEL'S PREVIEW (2026-11-30): one buffer, off the transport —
   * it neither moves the playhead nor takes the playback speed — through
   * the same output device and master volume as everything else.
   */
  private preview: { source: AudioBufferSourceNode; startedAt: number; offset: number } | null = null;

  async playPreview(buffer: AudioBuffer, offset = 0, onEnded?: () => void): Promise<void> {
    this.stopPreview();
    const context = Tone.getContext();
    // (Nothing may land between the await and the start but a newer preview)
    const token = ++this.previewToken;
    await Tone.start();
    if (token !== this.previewToken) return;
    const source = context.createBufferSource();
    source.buffer = buffer;
    if (!this.previewGain) {
      this.previewGain = new Tone.Gain(this.masterVolume);
      this.previewGain.toDestination();
    }
    Tone.connect(source, this.previewGain);
    const from = Math.max(0, Math.min(offset, buffer.duration));
    const preview = { source, startedAt: context.currentTime, offset: from };
    source.onended = () => {
      source.disconnect();
      if (this.preview !== preview) return;
      this.preview = null;
      onEnded?.();
    };
    this.preview = preview;
    source.start(0, from);
  }
  private previewToken = 0;

  /** Stops the preview; its `onEnded` is not called */
  stopPreview(): void {
    this.previewToken += 1;
    const preview = this.preview;
    this.preview = null;
    if (preview) { try { preview.source.stop(); } catch { /* already ended */ } }
  }

  /** Seconds into the previewed file, or null when none is playing */
  getPreviewPosition(): number | null {
    return this.preview ? this.preview.offset + (Tone.getContext().currentTime - this.preview.startedAt) : null;
  }

  /**
   * Clean up resources
   */
  cleanup(): void {
    this.stop();
    this.stopPreview();

    // Dispose of all players and volumes
    this.players.forEach(player => player.dispose());
    this.volumes.forEach(volume => volume.dispose());
    this.trackGains.forEach(gain => gain.dispose());
    this.trackAutomationGains.forEach(gain => gain.dispose());
    this.trackAutomationGains.clear();
    this.trackPanners.forEach(panner => panner.dispose());
    this.trackPanners.clear();
    this.meters.forEach(meter => meter.dispose());
    if (this.masterMeter) {
      this.masterMeter.dispose();
      this.masterMeter = null;
    }
    if (this.masterGain) {
      this.masterGain.dispose();
      this.masterGain = null;
    }

    // Dispose MIDI synths and scheduled events
    this.scheduledMidiEvents.forEach(id => Tone.getTransport().clear(id));
    this.scheduledMidiEvents = [];
    this.midiSynths.forEach(s => s.dispose());
    this.midiSynths.clear();

    this.players.clear();
    this.volumes.clear();
    this.trackGains.clear();
    this.meters.clear();
  }

  /**
   * Set loop region boundaries
   */
  setLoopRegion(start: number | null, end: number | null): void {
    this.loopStart = start;
    this.loopEnd = end;

    const transport = Tone.getTransport();

    if (start !== null && end !== null) {
      // In ticks, so the loop points hold at any varispeed
      transport.loopStart = this.atTicks(start);
      transport.loopEnd = this.atTicks(end);
    }
    this.replanMaster();
  }

  /**
   * The buffer a clip plays from, by loadClips's rule: `sourceClipId`
   * (split right-segments point back at the owner), else the clip's
   * own id, else a same-track sibling that shares the clip's waveform
   * array (a split whose sourceClipId was never set).
   */
  private resolveClipBuffer(clip: any, siblings: any[]): AudioBuffer | undefined { // justified: the host's clip shape — pending audio-package sweep
    const own = this.audioBuffers.get(String(clip.sourceClipId ?? clip.id));
    if (own || !clip.waveform) return own;
    for (const sibling of siblings) {
      if (sibling === clip || sibling.waveform !== clip.waveform) continue;
      const found = this.audioBuffers.get(String(sibling.sourceClipId ?? sibling.id));
      if (found) return found;
    }
    return undefined;
  }

  /**
   * Render ONE clip as it plays — its visible region (trimStart,
   * duration), envelope and quick fades baked as live playback bakes
   * them, pitch and speed through the same player (makePlayer) — to a
   * WAV blob at the requested sample rate (2026-10-06, the Clip
   * properties panel's Export). A lone clip has no crossfades, so
   * computeClipGainSegments on it alone yields its quick fades only.
   */
  async exportClip(clip: any, options: { sampleRate?: number; siblings?: any[] } = {}): Promise<{ blob: Blob; duration: number; sampleRate: number }> { // justified: the host's clip shape — pending audio-package sweep
    await Tone.start();
    const source = this.resolveClipBuffer(clip, options.siblings ?? []);
    if (!source) throw new Error('This clip has no audio to export');
    const audioBuffer = this.playableBuffer(clip, source, String(clip.sourceClipId ?? clip.id)).buffer;
    const duration = Number(clip.duration);
    if (!(duration > 0)) throw new Error('This clip has no length to export');

    const numChannels = Math.min(audioBuffer.numberOfChannels, 2);
    const envelopePoints = (clip.envelopePoints ?? []) as EnvelopeGainPoint[];
    const gainSegments = computeClipGainSegments([clip]).get(String(clip.id)) ?? [];
    const channels: Float32Array[] = [];
    for (let ch = 0; ch < numChannels; ch++) {
      let channelData = envelopePoints.length > 0
        ? applyEnvelopeToChannel(audioBuffer.getChannelData(ch), envelopePoints, audioBuffer.sampleRate, duration)
        : audioBuffer.getChannelData(ch);
      if (gainSegments.length > 0) {
        channelData = applyGainSegmentsToChannel(channelData, gainSegments, audioBuffer.sampleRate);
      }
      channels.push(channelData);
    }
    const toneBuffer = Tone.ToneAudioBuffer.fromArray(channels);

    const sampleRate = options.sampleRate ?? Tone.context.sampleRate;
    const rendered = await Tone.Offline(() => {
      // Inside Offline, Tone.getDestination() is the offline context's
      const player = this.makePlayer(toneBuffer, clip, undefined, false);
      player.start(0, clip.trimStart || 0, duration);
    }, duration, numChannels, sampleRate);

    const wavArrayBuffer = audioBufferToWav(rendered.get() as AudioBuffer);
    return { blob: new Blob([wavArrayBuffer], { type: 'audio/wav' }), duration, sampleRate };
  }

  /**
   * The SAMPLES of a time range on some tracks, mixed to MONO at the
   * first source's rate (2026-11-16, Plot spectrum): every clip that
   * overlaps the range contributes its visible audio (trimStart honoured,
   * a reversed clip read from its mirror), channels averaged, tracks
   * summed (`mixRegion`). Envelope, fades, pitch and speed are NOT applied
   * here; `readRegionAsHeard` applies pitch and speed. Null when no clip in
   * the range has a buffer. `rates` lists the sources' distinct sample
   * rates (2026-12-08): more than one, and the host refuses to plot them as
   * one curve, as Audacity 3 does (the spec's AC16).
   */
  readRegion(tracks: any[], startTime: number, endTime: number): RegionSamples | null { // justified: Track[] not imported into audio package — pending audio-package sweep
    if (!(endTime > startTime)) return null;
    return mixRegion(this.regionClips(tracks, startTime, endTime).map(({ clip, buffer }) => ({
      start: clip.start, duration: clip.duration, offset: clip.trimStart || 0, buffer,
    })), startTime, endTime);
  }

  /**
   * Whether a range on some tracks has any audio to read (2026-12-28): a clip
   * overlapping it whose audio the engine holds. Cheap — nothing is read —
   * so Plot spectrum can dim its button before a press. A clip of pure
   * silence still counts: only reading the samples finds that.
   */
  regionHasAudio(tracks: any[], startTime: number, endTime: number): boolean { // justified: Track[] not imported into audio package — pending audio-package sweep
    return endTime > startTime && this.regionClips(tracks, startTime, endTime).length > 0;
  }

  /**
   * Whether a clip with audio inside the range is stretched or pitch-shifted
   * (2026-12-29), known from the clips alone: Plot spectrum says so before a
   * press, since such a clip is read from its original audio.
   */
  regionAltered(tracks: any[], startTime: number, endTime: number): boolean { // justified: Track[] not imported into audio package — pending audio-package sweep
    if (endTime <= startTime) return false;
    return this.regionClips(tracks, startTime, endTime).some(({ clip }) => clipRenderWindow(clip, startTime, endTime).render);
  }

  /**
   * The range from the clips' ORIGINAL audio (2026-12-28, the spec's AC18):
   * a stretched or pitched clip is read before its stretch or pitch shift
   * (`mixOriginalRegion`), and `altered` says one was in the range, so Plot
   * spectrum can warn that the frequencies are the original audio's, not
   * what is heard. Synchronous: nothing is rendered.
   */
  readRegionOriginal(tracks: any[], startTime: number, endTime: number): (RegionSamples & { altered: boolean }) | null { // justified: Track[] not imported into audio package — pending audio-package sweep
    return mixOriginalRegion(this.regionClips(tracks, startTime, endTime), startTime, endTime);
  }

  /**
   * UNUSED SINCE 2026-12-28 (Plot spectrum reads the original audio, AC18),
   * kept for a revert. The range AS IT IS HEARD (2026-12-08, the spec's AC18 / #5903 —
   * "analyse as heard", where Audacity 3 refuses until the clip is
   * rendered): as readRegion, but a clip with its own SPEED or PITCH is
   * first rendered through its player (`makePlayer`, not live, so the
   * playback speed is not applied) for the part inside the range, at its
   * source's rate. Envelope and fades stay unapplied: an analyser reads the
   * audio, not the mix.
   */
  async readRegionAsHeard(tracks: any[], startTime: number, endTime: number): Promise<RegionSamples | null> { // justified: Track[] not imported into audio package — pending audio-package sweep
    if (!(endTime > startTime)) return null;
    const parts: RegionPart[] = [];
    for (const { clip, buffer } of this.regionClips(tracks, startTime, endTime)) {
      const w = clipRenderWindow(clip, startTime, endTime);
      if (!w.render) {
        parts.push({ start: clip.start, duration: clip.duration, offset: clip.trimStart || 0, buffer });
        continue;
      }
      if (!(w.to > w.from)) continue;
      await Tone.start();
      const channels = Math.min(buffer.numberOfChannels, 2);
      const toneBuffer = Tone.ToneAudioBuffer.fromArray(Array.from({ length: channels }, (_, ch) => buffer.getChannelData(ch)));
      const rendered = await Tone.Offline(() => {
        const player = this.makePlayer(toneBuffer, clip, undefined, false);
        player.start(0, w.sourceOffset, w.to - w.from);
      }, w.to - w.from, channels, buffer.sampleRate);
      parts.push({ start: w.from, duration: w.to - w.from, offset: 0, buffer: rendered.get() as AudioBuffer });
    }
    return mixRegion(parts, startTime, endTime);
  }

  /** The clips overlapping a range that have audio, each with its playable buffer */
  private regionClips(tracks: any[], startTime: number, endTime: number): { clip: any; buffer: AudioBuffer }[] { // justified: the host's track and clip shapes — pending audio-package sweep
    const parts: { clip: any; buffer: AudioBuffer }[] = []; // justified: the host's clip shape
    for (const track of tracks) {
      const clips = track?.clips ?? [];
      for (const clip of clips) {
        const clipEnd = clip.start + clip.duration;
        if (clipEnd <= startTime || clip.start >= endTime) continue;
        const source = this.resolveClipBuffer(clip, clips);
        if (!source) continue;
        parts.push({ clip, buffer: this.playableBuffer(clip, source, String(clip.sourceClipId ?? clip.id)).buffer });
      }
    }
    return parts;
  }

  /**
   * Enable or disable looping
   */
  /**
   * Mixdown all clips from the given tracks into a single stereo WAV blob.
   * Applies envelope automation per clip using native OfflineAudioContext.
   */
  async mixdown(tracks: any[], masterAutomation: MasterPoint[] = []): Promise<{ blob: Blob; duration: number; waveformData: number[] }> { // justified: Track[] not imported into audio package — pending audio-package sweep
    await Tone.start();

    let totalDuration = 0;
    for (const track of tracks) {
      for (const clip of track.clips ?? []) {
        const end = clip.start + clip.duration;
        if (end > totalDuration) totalDuration = end;
      }
    }

    if (totalDuration === 0) throw new Error('No audio clips to mix down');
    totalDuration += 0.1;

    const sampleRate = Tone.context.sampleRate;
    const offlineCtx = new OfflineAudioContext(2, Math.ceil(totalDuration * sampleRate), sampleRate);

    for (const track of tracks) {
      // Same crossfade/occlusion gains live playback bakes (crossfadeGain.ts)
      const trackGainSegments = computeClipGainSegments(track.clips ?? []);
      const laneVolume = volumeLanePoints(track);
      const lanePan: MasterPoint[] = track.automation?.pan ?? [];
      for (const clip of track.clips ?? []) {
        const sourceBuffer = this.audioBuffers.get(String(clip.id));
        if (!sourceBuffer) continue;
        const audioBuffer = this.playableBuffer(clip, sourceBuffer, String(clip.id)).buffer;

        const numChannels = Math.min(audioBuffer.numberOfChannels, 2);
        const offlineBuffer = offlineCtx.createBuffer(numChannels, audioBuffer.length, audioBuffer.sampleRate);
        // Clip gain: bake the envelope into each channel — the same math
        // live playback bakes into its players (the previous gain-node
        // ramps here read `pt.value`, but envelope points carry `db`, so
        // envelopes never actually applied to exports).
        const envelopePoints = (clip.envelopePoints ?? []) as EnvelopeGainPoint[];
        const gainSegments = trackGainSegments.get(String(clip.id)) ?? [];
        for (let ch = 0; ch < numChannels; ch++) {
          let channelData = envelopePoints.length > 0
            ? applyEnvelopeToChannel(audioBuffer.getChannelData(ch), envelopePoints, audioBuffer.sampleRate, clip.duration)
            : audioBuffer.getChannelData(ch);
          if (gainSegments.length > 0) {
            channelData = applyGainSegmentsToChannel(channelData, gainSegments, audioBuffer.sampleRate);
          }
          // The track's Volume lane (automation lanes, 2026-12-15): source
          // sample i plays at clip.start + i/rate − trimStart. A copy: the
          // data may be the source buffer's own
          if (laneVolume.length > 0) {
            channelData = new Float32Array(channelData);
            applyMasterAutomation([channelData], audioBuffer.sampleRate, laneVolume, clip.start - (clip.trimStart || 0));
          }
          offlineBuffer.copyToChannel(channelData, ch);
        }

        const source = offlineCtx.createBufferSource();
        source.buffer = offlineBuffer;
        // The track's pan: the knob's, or its Pan lane's curve, on the
        // project's clock (automation lanes, 2026-12-15)
        const panner = offlineCtx.createStereoPanner();
        schedulePan(panner.pan, { points: lanePan, base: track.pan ?? 0, from: 0, to: totalDuration, at: 0, speed: 1, playing: true });
        source.connect(panner);
        panner.connect(offlineCtx.destination);
        // Honor trimStart, matching live playback's
        // player.sync().start(clip.start, trimStart, clip.duration) —
        // the previous offset of 0 exported the wrong audio for
        // trimmed/split clips.
        source.start(clip.start, clip.trimStart || 0, clip.duration);
      }
    }

    const rawBuffer = await offlineCtx.startRendering();
    // The master volume automation, as playback hears it (not the master
    // volume: an export is the mix, not the monitoring level)
    const rendered: Float32Array[] = [];
    for (let ch = 0; ch < rawBuffer.numberOfChannels; ch++) rendered.push(rawBuffer.getChannelData(ch));
    applyMasterAutomation(rendered, rawBuffer.sampleRate, masterAutomation);

    const wavArrayBuffer = audioBufferToWav(rawBuffer);
    const blob = new Blob([wavArrayBuffer], { type: 'audio/wav' });

    // Downsample to signed min/max pairs for WaveformPreview (interleaved: max, min, max, min...)
    // Use ~100 pixels per second so silence gaps are preserved at any duration
    const channelData = rawBuffer.getChannelData(0);
    const targetPixels = Math.max(500, Math.ceil(totalDuration * 100));
    const blockSize = Math.floor(channelData.length / targetPixels);
    const waveformData: number[] = [];
    for (let i = 0; i < targetPixels; i++) {
      let min = 0;
      let max = 0;
      for (let j = 0; j < blockSize; j++) {
        const s = channelData[i * blockSize + j] ?? 0;
        if (s > max) max = s;
        if (s < min) min = s;
      }
      // Push max then min so WaveformPreview gets signed values
      waveformData.push(max);
      waveformData.push(min);
    }

    return { blob, duration: totalDuration, waveformData };
  }

  setLoopEnabled(enabled: boolean): void {
    this.loopEnabled = enabled;
    const transport = Tone.getTransport();
    transport.loop = enabled;
    this.replanMaster();
  }

  /**
   * Get current loop state
   */
  getLoopState(): { enabled: boolean; start: number | null; end: number | null } {
    return {
      enabled: this.loopEnabled,
      start: this.loopStart,
      end: this.loopEnd,
    };
  }
}

// Singleton instance
let audioPlaybackManager: AudioPlaybackManager | null = null;

/**
 * Get or create the audio playback manager instance
 */
export function getAudioPlaybackManager(): AudioPlaybackManager {
  if (!audioPlaybackManager) {
    audioPlaybackManager = new AudioPlaybackManager();
  }
  return audioPlaybackManager;
}
