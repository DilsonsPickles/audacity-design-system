/**
 * AIFF / AIFF-C PCM, read by hand: Chromium's decodeAudioData refuses AIFF
 * outright, and a Mac's music folders are full of it. Big-endian PCM
 * ('NONE' / 'twos'), little-endian ('sowt'), 32-bit float ('fl32'); any
 * other compression is null, for the caller to report.
 */
export interface PcmAudio { sampleRate: number; channels: Float32Array[] }

const tag = (v: DataView, at: number) =>
  String.fromCharCode(v.getUint8(at), v.getUint8(at + 1), v.getUint8(at + 2), v.getUint8(at + 3));

/** The 80-bit extended float AIFF keeps its sample rate in */
function readExtended(v: DataView, at: number): number {
  const exponent = (v.getUint16(at) & 0x7fff) - 16383;
  const hi = v.getUint32(at + 2);
  const lo = v.getUint32(at + 6);
  return (hi * 2 ** (exponent - 31)) + (lo * 2 ** (exponent - 63));
}

export const isAiff = (data: ArrayBuffer): boolean => {
  if (data.byteLength < 12) return false;
  const v = new DataView(data);
  return tag(v, 0) === 'FORM' && (tag(v, 8) === 'AIFF' || tag(v, 8) === 'AIFC');
};

export function parseAiff(data: ArrayBuffer): PcmAudio | null {
  if (!isAiff(data)) return null;
  const v = new DataView(data);
  let numChannels = 0, bits = 0, sampleRate = 0, compression = 'NONE';
  let frames = 0, soundAt = -1, soundEnd = -1;
  for (let at = 12; at + 8 <= data.byteLength;) {
    const id = tag(v, at);
    const size = v.getUint32(at + 4);
    const body = at + 8;
    if (id === 'COMM' && body + 18 <= data.byteLength) {
      numChannels = v.getUint16(body);
      frames = v.getUint32(body + 2);
      bits = v.getUint16(body + 6);
      sampleRate = readExtended(v, body + 8);
      if (size >= 22 && body + 22 <= data.byteLength) compression = tag(v, body + 18);
    } else if (id === 'SSND' && body + 8 <= data.byteLength) {
      soundAt = body + 8 + v.getUint32(body);
      soundEnd = Math.min(body + size, data.byteLength);
    }
    at = body + size + (size % 2);
  }
  const float = compression === 'fl32' || compression === 'FL32';
  if (!numChannels || !(sampleRate > 0) || soundAt < 0) return null;
  if (!float && compression !== 'NONE' && compression !== 'twos' && compression !== 'sowt') return null;
  const bytes = Math.ceil(bits / 8);
  if (bytes < 1 || bytes > 4 || (float && bytes !== 4)) return null;
  const little = compression === 'sowt';
  const length = Math.max(0, Math.min(frames, Math.floor((soundEnd - soundAt) / (bytes * numChannels))));
  const channels = Array.from({ length: numChannels }, () => new Float32Array(length));
  const scale = 2 ** (bytes * 8 - 1);
  let at = soundAt;
  for (let i = 0; i < length; i++) {
    for (let c = 0; c < numChannels; c++, at += bytes) {
      if (float) { channels[c][i] = v.getFloat32(at); continue; }
      let sample: number;
      if (bytes === 1) sample = v.getInt8(at);
      else if (bytes === 2) sample = v.getInt16(at, little);
      else if (bytes === 4) sample = v.getInt32(at, little);
      else {
        sample = little
          ? (v.getInt8(at + 2) << 16) | v.getUint16(at, true)
          : (v.getInt8(at) << 16) | v.getUint16(at + 1);
      }
      channels[c][i] = sample / scale;
    }
  }
  return { sampleRate, channels };
}
