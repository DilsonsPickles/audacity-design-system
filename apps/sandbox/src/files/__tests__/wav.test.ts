import { afterEach, describe, expect, it, vi } from 'vitest';
import { isWav, parseWav } from '../wav';
import { decodeAudio } from '../decodeAudio';

interface WavOptions { tag?: number; rate?: number; before?: number[]; dataSize?: number; extensible?: number }
/** A minimal WAV: the bytes given as its sound */
function wav(channels: number, bits: number, sound: number[], { tag = 1, rate = 44100, before = [], dataSize, extensible }: WavOptions = {}): ArrayBuffer {
  const out: number[] = [];
  const str = (s: string) => out.push(...[...s].map((c) => c.charCodeAt(0)));
  const u32 = (n: number) => out.push(n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255);
  const u16 = (n: number) => out.push(n & 255, (n >>> 8) & 255);
  const align = channels * Math.ceil(bits / 8);
  str('RIFF'); u32(0); str('WAVE');
  str('fmt '); u32(extensible === undefined ? 16 : 40);
  u16(extensible === undefined ? tag : 0xfffe); u16(channels); u32(rate); u32(rate * align); u16(align); u16(bits);
  if (extensible !== undefined) { u16(22); u16(bits); u32(0); u16(extensible); out.push(0, 0, 0, 0, 0x10, 0, 0x80, 0, 0, 0xaa, 0, 0x38, 0x9b, 0x71); }
  out.push(...before);
  str('data'); u32(dataSize ?? sound.length); out.push(...sound);
  return new Uint8Array(out).buffer;
}
const f32 = (...v: number[]) => [...new Uint8Array(new Float32Array(v).buffer)];
const f64 = (...v: number[]) => [...new Uint8Array(new Float64Array(v).buffer)];
/** A 'LIST' chunk of `size` bytes, padded to even as RIFF pads */
const list = (size: number) => [0x4c, 0x49, 0x53, 0x54, size, 0, 0, 0, ...Array(size + (size % 2)).fill(7)];

describe('parseWav', () => {
  it('reads 16-bit stereo at the file\'s own rate', async () => {
    const pcm = (await parseWav(wav(2, 16, [0x00, 0x40, 0x00, 0xc0, 0x00, 0x00, 0xff, 0x7f], { rate: 48000 })))!;
    expect(pcm.sampleRate).toBe(48000);
    expect([...pcm.channels[0]]).toEqual([0.5, 0]);
    expect(pcm.channels[1][0]).toBe(-0.5);
    expect(pcm.channels[1][1]).toBeCloseTo(1, 3);
  });

  it('reads 8-bit (unsigned), 24-bit and 32-bit, their signs included', async () => {
    expect([...(await parseWav(wav(1, 8, [0x80, 0xc0, 0x40])))!.channels[0]]).toEqual([0, 0.5, -0.5]);
    expect([...(await parseWav(wav(1, 24, [0, 0, 0xc0, 0, 0, 0x40])))!.channels[0]]).toEqual([-0.5, 0.5]);
    expect([...(await parseWav(wav(1, 32, [0, 0, 0, 0xc0, 0, 0, 0, 0x40])))!.channels[0]]).toEqual([-0.5, 0.5]);
  });

  it('reads 32- and 64-bit float', async () => {
    expect([...(await parseWav(wav(1, 32, f32(0.25, -1), { tag: 3 })))!.channels[0]]).toEqual([0.25, -1]);
    expect([...(await parseWav(wav(2, 64, f64(0.25, -0.75), { tag: 3 })))!.channels.map((c) => c[0])]).toEqual([0.25, -0.75]);
  });

  it('reads the extensible form by its sub-format', async () => {
    expect([...(await parseWav(wav(1, 16, [0x00, 0x40], { extensible: 1 })))!.channels[0]]).toEqual([0.5]);
    expect([...(await parseWav(wav(1, 32, f32(0.5), { extensible: 3 })))!.channels[0]]).toEqual([0.5]);
    expect(await parseWav(wav(1, 16, [0, 0], { extensible: 2 }))).toBeNull();
  });

  it('steps over other chunks, their padding included, and reads sound that starts on an odd byte', async () => {
    expect([...(await parseWav(wav(1, 16, [0x00, 0x40, 0x00, 0xc0], { before: list(6) })))!.channels[0]]).toEqual([0.5, -0.5]);
    expect([...(await parseWav(wav(1, 16, [0x00, 0x40, 0x00, 0xc0], { before: list(3) })))!.channels[0]]).toEqual([0.5, -0.5]);
    // 58 bytes in: not on a 32-bit boundary
    expect([...(await parseWav(wav(1, 32, f32(0.5, -0.25), { tag: 3, before: list(6) })))!.channels[0]]).toEqual([0.5, -0.25]);
  });

  it('a sound length of nothing, or past the file\'s end, is the rest of the file; a part frame is dropped', async () => {
    expect((await parseWav(wav(1, 16, [0, 0x40, 0, 0x40], { dataSize: 0 })))!.channels[0]).toHaveLength(2);
    expect((await parseWav(wav(1, 16, [0, 0x40, 0, 0x40], { dataSize: 0xffffffff })))!.channels[0]).toHaveLength(2);
    expect((await parseWav(wav(2, 16, [0, 0x40, 0, 0x40, 0, 0x40])))!.channels[0]).toHaveLength(1);
  });

  it('leaves what it cannot read to the browser: compressed sound, odd formats, anything that is not WAV', async () => {
    expect(await parseWav(wav(1, 4, [0, 0], { tag: 2 }))).toBeNull(); // ADPCM
    expect(await parseWav(wav(1, 16, [0, 0], { tag: 3 }))).toBeNull(); // 16-bit float is nothing
    expect(await parseWav(wav(1, 16, [0, 0], { rate: 0 }))).toBeNull();
    expect(isWav(new ArrayBuffer(4))).toBe(false);
    expect(await parseWav(new ArrayBuffer(64))).toBeNull();
  });

  it('a long file is read in turns, so the window is never held up', async () => {
    const frames = (1 << 20) + 5;
    const sound = new Uint8Array(frames * 2);
    sound[sound.length - 1] = 0x40; // the last sample: 0.5
    const data = new Uint8Array(wav(1, 16, [], { dataSize: sound.length })).length;
    const whole = new Uint8Array(data + sound.length);
    whole.set(new Uint8Array(wav(1, 16, [], { dataSize: sound.length }))); whole.set(sound, data);
    let done = false;
    const pending = parseWav(whole.buffer).then((pcm) => { done = true; return pcm; });
    for (let n = 0; n < 5; n++) await Promise.resolve();
    expect(done).toBe(false); // still at it: it gave way
    const pcm = (await pending)!;
    expect(pcm.channels[0]).toHaveLength(frames);
    expect(pcm.channels[0][frames - 1]).toBe(0.5);
  });
});

describe('decodeAudio', () => {
  afterEach(() => vi.unstubAllGlobals());
  class FakeBuffer {
    length: number; numberOfChannels: number; sampleRate: number; duration: number; data: Float32Array[];
    constructor(o: { length: number; numberOfChannels: number; sampleRate: number }) {
      Object.assign(this, o); this.length = o.length; this.numberOfChannels = o.numberOfChannels; this.sampleRate = o.sampleRate;
      this.duration = o.length / o.sampleRate; this.data = Array.from({ length: o.numberOfChannels }, () => new Float32Array(o.length));
    }
    getChannelData(c: number) { return this.data[c]; }
  }

  it('reads a WAV itself: no decoder is started, and the rate is the file\'s', async () => {
    const context = vi.fn();
    vi.stubGlobal('AudioBuffer', FakeBuffer);
    vi.stubGlobal('AudioContext', context);
    const buffer = await decodeAudio(wav(1, 16, [0x00, 0x40, 0x00, 0xc0], { rate: 22050 }));
    expect(context).not.toHaveBeenCalled();
    expect([buffer.sampleRate, buffer.length, [...buffer.getChannelData(0)]]).toEqual([22050, 2, [0.5, -0.5]]);
  });

  it('hands a WAV it cannot read to the browser\'s decoder', async () => {
    const decoded = {};
    const decodeAudioData = vi.fn(async () => decoded);
    vi.stubGlobal('AudioBuffer', FakeBuffer);
    vi.stubGlobal('AudioContext', class { decodeAudioData = decodeAudioData; close = async () => {}; });
    expect(await decodeAudio(wav(1, 4, [0, 0], { tag: 2 }))).toBe(decoded);
    expect(decodeAudioData).toHaveBeenCalledTimes(1);
  });
});
