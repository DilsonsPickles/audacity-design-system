import { describe, expect, it } from 'vitest';
import { isAiff, parseAiff } from '../aiff';
import { clipNameOf, formatFileDuration, formatFileSize, isAudioFileName } from '../audioFileTypes';

/** A minimal AIFF(-C): 44100 Hz, the bytes given as its sound */
function aiff(channels: number, bits: number, sound: number[], compression?: string): ArrayBuffer {
  const out: number[] = [];
  const str = (s: string) => out.push(...[...s].map((c) => c.charCodeAt(0)));
  const u32 = (n: number) => out.push((n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255);
  const u16 = (n: number) => out.push((n >>> 8) & 255, n & 255);
  str('FORM'); u32(0); str(compression ? 'AIFC' : 'AIFF');
  str('COMM'); u32(compression ? 24 : 18);
  u16(channels); u32(sound.length / (channels * Math.ceil(bits / 8))); u16(bits);
  out.push(0x40, 0x0e, 0xac, 0x44, 0, 0, 0, 0, 0, 0); // 44100, 80-bit extended
  if (compression) { str(compression); u16(0); }
  str('SSND'); u32(sound.length + 8); u32(0); u32(0); out.push(...sound);
  return new Uint8Array(out).buffer;
}

describe('parseAiff', () => {
  it('reads 16-bit big-endian stereo', () => {
    const pcm = parseAiff(aiff(2, 16, [0x40, 0x00, 0xc0, 0x00, 0x00, 0x00, 0x7f, 0xff]))!;
    expect(pcm.sampleRate).toBe(44100);
    expect([...pcm.channels[0]]).toEqual([0.5, 0]);
    expect(pcm.channels[1][0]).toBe(-0.5);
    expect(pcm.channels[1][1]).toBeCloseTo(1, 3);
  });
  it('reads 24-bit, its sign included', () => {
    expect([...parseAiff(aiff(1, 24, [0xc0, 0, 0, 0x40, 0, 0]))!.channels[0]]).toEqual([-0.5, 0.5]);
  });
  it('reads little-endian sowt', () => {
    expect([...parseAiff(aiff(1, 16, [0x00, 0x40, 0x00, 0xc0], 'sowt'))!.channels[0]]).toEqual([0.5, -0.5]);
  });
  it('refuses a compression it cannot read, and anything that is not AIFF', () => {
    expect(parseAiff(aiff(1, 16, [0, 0], 'ima4'))).toBeNull();
    expect(isAiff(new ArrayBuffer(4))).toBe(false);
    expect(parseAiff(new ArrayBuffer(64))).toBeNull();
  });
});

describe('audio file names', () => {
  it('knows audio by its extension, whatever its case; never a dotfile', () => {
    expect(isAudioFileName('Kick.WAV')).toBe(true);
    expect(isAudioFileName('take.1.aiff')).toBe(true);
    expect(isAudioFileName('notes.txt')).toBe(false);
    expect(isAudioFileName('.wav')).toBe(false);
  });
  it('names, sizes and times', () => {
    expect(clipNameOf('take.1.wav')).toBe('take.1');
    expect([formatFileSize(512), formatFileSize(4200000), formatFileSize(48000000), formatFileSize(999900)]).toEqual(['512 B', '4.2 MB', '48 MB', '1.0 MB']);
    expect([formatFileDuration(12.9), formatFileDuration(3661)]).toEqual(['0:12', '1:01:01']);
  });
});
