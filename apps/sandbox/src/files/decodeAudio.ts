import type { Clip } from '../contexts/TracksContext';
import { buildClipWaveforms } from '../utils/clipWaveforms';
import { isAiff, parseAiff, type PcmAudio } from './aiff';
import { isWav, parseWav } from './wav';

function bufferOf(pcm: PcmAudio): AudioBuffer {
  const buffer = new AudioBuffer({ length: Math.max(1, pcm.channels[0].length), numberOfChannels: pcm.channels.length, sampleRate: pcm.sampleRate });
  pcm.channels.forEach((c, i) => buffer.getChannelData(i).set(c));
  return buffer;
}

/** A file's bytes as audio. Throws when they are not audio we can read. */
export async function decodeAudio(data: ArrayBuffer): Promise<AudioBuffer> {
  if (isAiff(data)) {
    const pcm = parseAiff(data);
    if (!pcm) throw new Error('This kind of AIFF file cannot be read');
    return bufferOf(pcm);
  }
  // WAV PCM is read by hand too (2026-12-01): about ten times quicker than
  // the browser's decoder, and at the file's own rate. One it cannot read
  // (compressed, or a rate an AudioBuffer will not take) goes on to it
  if (isWav(data)) {
    try {
      // straight into the buffer's own channels
      let buffer: AudioBuffer | null = null;
      const pcm = await parseWav(data, (numberOfChannels, frames, sampleRate) => {
        const made = new AudioBuffer({ length: Math.max(1, frames), numberOfChannels, sampleRate });
        buffer = made;
        return Array.from({ length: numberOfChannels }, (_, c) => made.getChannelData(c));
      });
      if (pcm && buffer) return buffer;
    } catch { /* the browser's decoder, below */ }
  }
  // Use a fresh AudioContext for decoding to avoid issues with Tone.js context state
  const decodeCtx = new AudioContext();
  try {
    return await decodeCtx.decodeAudioData(data);
  } finally {
    await decodeCtx.close();
  }
}

/** The clip a decoded file becomes, all but its start. Display waveforms are
 *  decimated peak/RMS arrays (see clipWaveforms); playback reads the
 *  AudioBuffer registered with AudioPlaybackManager, never these. */
export function buildFileClip(id: number, name: string, buffer: AudioBuffer): Omit<Clip, 'start'> {
  const left = buildClipWaveforms(buffer.getChannelData(0));
  const right = buffer.numberOfChannels >= 2 ? buildClipWaveforms(buffer.getChannelData(1)) : null;
  return {
    id,
    name,
    duration: buffer.duration,
    ...(right
      ? { waveformLeft: left.waveform, waveformRight: right.waveform, waveformLeftRms: left.rms, waveformRightRms: right.rms }
      : { waveform: left.waveform, waveformRms: left.rms }),
    envelopePoints: [],
    fullDuration: buffer.duration,
  };
}

/** An audio file from anywhere: the Files panel or a drop from the desktop */
export interface AudioFileItem {
  /** Same key = same file (the decode cache's) */
  key: string;
  name: string;
  read: () => Promise<ArrayBuffer>;
}

const CACHE_SECONDS = 1800;

/** The last few decoded files: previewing one then dropping it decodes once.
 *  Holds about half an hour of audio, always at least the newest file. */
export class DecodeCache {
  private entries = new Map<string, Promise<AudioBuffer>>();
  private durations = new Map<string, number>();
  constructor(private decode: (data: ArrayBuffer) => Promise<AudioBuffer> = decodeAudio) {}

  get(item: AudioFileItem): Promise<AudioBuffer> {
    const known = this.entries.get(item.key);
    if (known) {
      this.entries.delete(item.key);
      this.entries.set(item.key, known);
      return known;
    }
    const made = item.read().then((data) => this.decode(data)).then((buffer) => {
      this.durations.set(item.key, buffer.duration);
      this.trim();
      return buffer;
    });
    this.entries.set(item.key, made);
    made.catch(() => { this.entries.delete(item.key); });
    return made;
  }

  /** Known once the file has been decoded, however long ago */
  durationOf(key: string): number | undefined { return this.durations.get(key); }

  private trim() {
    let held = [...this.entries.keys()].reduce((sum, k) => sum + (this.durations.get(k) ?? 0), 0);
    for (const key of [...this.entries.keys()].slice(0, -1)) {
      if (held <= CACHE_SECONDS) return;
      held -= this.durations.get(key) ?? 0;
      this.entries.delete(key);
    }
  }
}
