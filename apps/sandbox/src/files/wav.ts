/**
 * WAV PCM, read by hand (2026-12-01, "why is this preview player so laggy?"):
 * the browser's decoder took ~390 ms to turn a 41 MB WAV into samples it
 * already holds, and resampled it on the way. Integer PCM (8 to 32 bits) and
 * float (32, 64), plain or WAVE_FORMAT_EXTENSIBLE; anything else is null, for
 * the browser's decoder to try.
 */
import type { PcmAudio } from './aiff';

const tag = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

export const isWav = (data: ArrayBuffer): boolean => {
  if (data.byteLength < 12) return false;
  const v = new DataView(data);
  return tag(v, 0) === 'RIFF' && tag(v, 8) === 'WAVE';
};

const PCM = 1;
const FLOAT = 3;
const EXTENSIBLE = 0xfffe;
/** Frames converted before giving the window a turn (under 10 ms of work) */
const TURN_FRAMES = 1 << 20;
/** WAV is little-endian, and so is every machine this runs on */
const LITTLE_ENDIAN = new Uint8Array(new Uint16Array([1]).buffer)[0] === 1;

interface WavHeader { numChannels: number; sampleRate: number; bytes: number; float: boolean; dataAt: number; frames: number }

function readHeader(data: ArrayBuffer): WavHeader | null {
  if (!isWav(data)) return null;
  const v = new DataView(data);
  let format = 0, numChannels = 0, sampleRate = 0, bits = 0, dataAt = -1, dataSize = 0;
  for (let at = 12; at + 8 <= data.byteLength;) {
    const id = tag(v, at);
    const size = v.getUint32(at + 4, true);
    const body = at + 8;
    if (id === 'fmt ' && body + 16 <= data.byteLength) {
      format = v.getUint16(body, true);
      numChannels = v.getUint16(body + 2, true);
      sampleRate = v.getUint32(body + 4, true);
      bits = v.getUint16(body + 14, true);
      // the real format is the start of the sub-format id
      if (format === EXTENSIBLE && size >= 26 && body + 26 <= data.byteLength) format = v.getUint16(body + 24, true);
    } else if (id === 'data') {
      dataAt = body;
      dataSize = size;
      break; // the sound runs to the end of what is read
    }
    at = body + size + (size % 2);
  }
  const float = format === FLOAT;
  const bytes = bits / 8;
  if (dataAt < 0 || (format !== PCM && !float)) return null;
  if (!Number.isInteger(bytes) || (float ? bytes !== 4 && bytes !== 8 : bytes < 1 || bytes > 4)) return null;
  // (what an AudioBuffer will take)
  if (numChannels < 1 || numChannels > 32 || sampleRate < 3000 || sampleRate > 768000) return null;
  // A length of nothing (a file still being written when it was closed), or
  // past the end, is the rest of the file
  const room = data.byteLength - dataAt;
  const size = dataSize > 0 && dataSize <= room ? dataSize : room;
  return { numChannels, sampleRate, bytes, float, dataAt, frames: Math.floor(size / (bytes * numChannels)) };
}

/** Gives way to the window for a turn. (A timer would do, but a run of them
 *  is held to 4 ms each: ten of those were a fifth of the whole job) */
const turn = (): Promise<void> => new Promise((resolve) => {
  if (typeof MessageChannel === 'undefined') { setTimeout(resolve, 0); return; }
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => { port1.close(); resolve(); };
  port2.postMessage(null);
});

/** Where the samples go: one array a channel, `frames` long. The caller's
 *  AudioBuffer hands out its own, so the sound is written once, in place
 *  (filling arrays and copying them in was 100 ms of a 41 MB file's 250) */
export type AllocateChannels = (numChannels: number, frames: number, sampleRate: number) => Float32Array[];

export async function parseWav(data: ArrayBuffer, allocate?: AllocateChannels): Promise<PcmAudio | null> {
  const header = LITTLE_ENDIAN ? readHeader(data) : null;
  if (!header) return null;
  const { numChannels, sampleRate, bytes, float, frames } = header;
  const values = frames * numChannels;
  // A typed view needs its start on a multiple of its size: the sound is
  // copied out when it is not (after a chunk of an odd number of words)
  const unit = bytes === 3 ? 1 : bytes;
  const source = header.dataAt % unit === 0 ? data : data.slice(header.dataAt, header.dataAt + values * bytes);
  const at = source === data ? header.dataAt : 0;
  const channels = allocate ? allocate(numChannels, frames, sampleRate) : Array.from({ length: numChannels }, () => new Float32Array(frames));

  let convert: (from: number, to: number) => void;
  if (bytes === 3) {
    const view = new Uint8Array(source, at, values * 3);
    convert = (from, to) => {
      for (let c = 0; c < numChannels; c++) {
        const out = channels[c];
        for (let i = from, b = (from * numChannels + c) * 3; i < to; i++, b += numChannels * 3) {
          out[i] = (((view[b + 2] << 24) >> 8) | (view[b + 1] << 8) | view[b]) / 8388608;
        }
      }
    };
  } else {
    const view = float
      ? (bytes === 4 ? new Float32Array(source, at, values) : new Float64Array(source, at, values))
      : bytes === 1 ? new Uint8Array(source, at, values) : bytes === 2 ? new Int16Array(source, at, values) : new Int32Array(source, at, values);
    // 8-bit is unsigned, about its middle
    const offset = bytes === 1 ? -128 : 0;
    const scale = float ? 1 : 1 / 2 ** (bytes * 8 - 1);
    convert = (from, to) => {
      for (let c = 0; c < numChannels; c++) {
        const out = channels[c];
        for (let i = from, j = from * numChannels + c; i < to; i++, j += numChannels) out[i] = (view[j] + offset) * scale;
      }
    };
  }

  for (let from = 0; from < frames; from += TURN_FRAMES) {
    const to = Math.min(frames, from + TURN_FRAMES);
    convert(from, to);
    if (to < frames) await turn();
  }
  return { sampleRate, channels };
}
