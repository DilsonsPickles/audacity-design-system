/**
 * Plot spectrum's reading of a time range (2026-11-16; as heard since
 * 2026-12-08, the spec's AC18 / #5903): the clips that overlap the range,
 * each a PART — where it sits on the timeline, how long, where in its
 * buffer it reads from — mixed to MONO at the first part's rate: channels
 * averaged, parts summed. Pure, so the sandbox's tests hold it.
 */

/** What mixRegion needs of an AudioBuffer */
export interface RegionBuffer {
  sampleRate: number;
  length: number;
  numberOfChannels: number;
  getChannelData(channel: number): Float32Array;
}

export interface RegionPart {
  /** where the part starts on the timeline, seconds */
  start: number;
  /** how long it lasts on the timeline, seconds */
  duration: number;
  /** where in its buffer the part's start reads from, seconds */
  offset: number;
  buffer: RegionBuffer;
}

export interface RegionSamples {
  samples: Float32Array;
  sampleRate: number;
  /** every distinct rate the parts have — more than one, and the host refuses to plot them as one curve (AC16) */
  rates: number[];
}

export function mixRegion(parts: RegionPart[], startTime: number, endTime: number): RegionSamples | null {
  if (parts.length === 0 || !(endTime > startTime)) return null;
  const sampleRate = parts[0].buffer.sampleRate;
  const rates = [...new Set(parts.map((p) => p.buffer.sampleRate))];
  const length = Math.max(1, Math.round((endTime - startTime) * sampleRate));
  const out = new Float32Array(length);
  for (const { start, duration, offset, buffer } of parts) {
    const channels = Array.from({ length: buffer.numberOfChannels }, (_, ch) => buffer.getChannelData(ch));
    const from = Math.max(startTime, start);
    const to = Math.min(endTime, start + duration);
    const i0 = Math.max(0, Math.round((from - startTime) * sampleRate));
    const i1 = Math.min(length, Math.round((to - startTime) * sampleRate));
    for (let i = i0; i < i1; i++) {
      const t = startTime + i / sampleRate - start + offset;
      const j = Math.round(t * buffer.sampleRate);
      if (j < 0 || j >= buffer.length) continue;
      let s = 0;
      for (const data of channels) s += data[j];
      out[i] += s / channels.length;
    }
  }
  return { samples: out, sampleRate, rates };
}

/**
 * What of a clip to RENDER before it is read (2026-12-08, "analyse as
 * heard"): a clip with its own speed (`stretchFactor`) or pitch
 * (`pitchSemitones`) is rendered through its player for the part inside
 * the range — `from` … `to` on the timeline, starting `sourceOffset`
 * seconds into its source (the trim, plus the time in through the
 * stretch). A plain clip is read as it is.
 */
export function clipRenderWindow(
  clip: { start: number; duration: number; trimStart?: number; stretchFactor?: number; pitchSemitones?: number },
  startTime: number,
  endTime: number,
): { render: boolean; from: number; to: number; sourceOffset: number } {
  const stretch = typeof clip.stretchFactor === 'number' && clip.stretchFactor > 0 ? clip.stretchFactor : 1;
  const semitones = typeof clip.pitchSemitones === 'number' && Number.isFinite(clip.pitchSemitones) ? clip.pitchSemitones : 0;
  const from = Math.max(startTime, clip.start);
  const to = Math.min(endTime, clip.start + clip.duration);
  return {
    render: stretch !== 1 || semitones !== 0,
    from,
    to,
    sourceOffset: (clip.trimStart || 0) + (from - clip.start) / stretch,
  };
}
