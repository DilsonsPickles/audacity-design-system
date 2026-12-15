import { describe, it, expect } from 'vitest';
import { getAllEffects, getEffectByName, formatEffectParameter } from '../effectRegistry';

// EFFECT PARAMETERS (2026-12-15, "Now give me effect parameters"): what an
// automation lane can be pointed at on an effect
describe('effect parameters', () => {
  it('Reverb has the three its dialog shows; Wet/Dry is a percentage', () => {
    const reverb = getEffectByName('Reverb')!;
    expect(reverb.parameters!.map((p) => p.name)).toEqual(['Decay', 'Pre-delay', 'Wet/Dry']);
    const wet = reverb.parameters!.find((p) => p.id === 'wet')!;
    expect([wet.min, wet.max, wet.default, wet.unit]).toEqual([0, 100, 100, '%']);
  });

  it('Compressor and Limiter have parameters; the Spectrum analyzer has none', () => {
    expect(getEffectByName('Compressor')!.parameters!.map((p) => p.id)).toEqual(
      ['threshold', 'makeup', 'knee', 'ratio', 'lookahead', 'attack', 'release'],
    );
    expect(getEffectByName('Limiter')!.parameters!.map((p) => p.id)).toEqual(
      ['threshold', 'makeup', 'knee', 'lookahead', 'release'],
    );
    expect(getEffectByName('Spectrum analyzer')!.parameters ?? []).toEqual([]);
  });

  it('every parameter\'s default is inside its range, and ids are unique on their effect', () => {
    for (const effect of getAllEffects()) {
      const ids = (effect.parameters ?? []).map((p) => p.id);
      expect(new Set(ids).size).toBe(ids.length);
      for (const p of effect.parameters ?? []) {
        expect(p.min).toBeLessThan(p.max);
        expect(p.default).toBeGreaterThanOrEqual(p.min);
        expect(p.default).toBeLessThanOrEqual(p.max);
      }
    }
  });

  it('a value reads with its unit', () => {
    const c = getEffectByName('Compressor')!.parameters!;
    expect(formatEffectParameter(c.find((p) => p.id === 'threshold')!, -12.34)).toBe('-12.3 dB');
    expect(formatEffectParameter(c.find((p) => p.id === 'ratio')!, 4)).toBe('4.0:1');
    expect(formatEffectParameter(c.find((p) => p.id === 'attack')!, 30.4)).toBe('30 ms');
    expect(formatEffectParameter(getEffectByName('Reverb')!.parameters!.find((p) => p.id === 'wet')!, 49.6)).toBe('50%');
  });

  it('an unknown name finds nothing', () => {
    expect(getEffectByName('Nope')).toBeUndefined();
  });
});
