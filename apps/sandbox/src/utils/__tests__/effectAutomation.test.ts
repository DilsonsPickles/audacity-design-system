/**
 * EFFECT PARAMETERS (2026-12-15, "Now give me effect parameters"): a lane's
 * parameter can be one of an effect ON ITS TRACK — "Reverb: Wet/Dry". The
 * effect is named by its instance id on the track, so reordering the chain
 * moves nothing and two Reverbs are two sets of parameters.
 */
import { describe, it, expect } from 'vitest';
import { PAN_ENVELOPE_SCALE, DB_ENVELOPE_SCALE } from '@audacity-ui/components';
import {
  effectParam, parseEffectParam, automationParamOptions, laneParamInfo, withEffectInstanceIds, readTrackAutomation, playableEffectAutomation, automatedValue,
} from '../automationLanes';

const fx = (name: string, instanceId?: number) => ({ id: name.toLowerCase(), name, enabled: true, ...(instanceId ? { instanceId } : {}) });

describe('an effect parameter as a lane\'s parameter', () => {
  it('is keyed by the effect\'s instance id and the parameter\'s id, and reads back', () => {
    expect(effectParam(3, 'wet')).toBe('fx:3:wet');
    expect(parseEffectParam('fx:3:wet')).toEqual({ instanceId: 3, paramId: 'wet' });
    expect(parseEffectParam('volume')).toBeNull();
    expect(parseEffectParam('fx:x:wet')).toBeNull();
  });

  // 2026-12-15, "perhaps each effect will be a parent menu item in the
  // automation parameter picker?"
  it('the picker lists Volume and Pan, then each effect as a PARENT with its parameters under it, in the chain\'s order', () => {
    const options = automationParamOptions({ effects: [fx('Reverb', 1), fx('Limiter', 2)] });
    expect(options.map((o) => o.label)).toEqual(['Volume', 'Pan', 'Reverb', 'Limiter']);
    expect(options[0]).toEqual({ value: 'volume', label: 'Volume' });
    expect(options[2].children).toEqual([
      { value: 'fx:1:decay', label: 'Decay' },
      { value: 'fx:1:preDelay', label: 'Pre-delay' },
      { value: 'fx:1:wet', label: 'Wet/Dry' },
    ]);
    expect(options[3].children!.map((c) => c.label)).toEqual(['Threshold', 'Make-up target', 'Knee width', 'Lookahead', 'Release']);
    // A parent is a row, not a value: its key is not a parameter
    expect(options[2].value).toBe('fx:1');
  });

  it('a track with no effects lists Volume and Pan alone; an effect with no parameters adds nothing', () => {
    expect(automationParamOptions({}).map((o) => o.label)).toEqual(['Volume', 'Pan']);
    expect(automationParamOptions({ effects: [fx('Spectrum analyzer', 1)] }).map((o) => o.label)).toEqual(['Volume', 'Pan']);
  });

  it('a second effect of the same kind is numbered', () => {
    const labels = automationParamOptions({ effects: [fx('Reverb', 1), fx('Reverb', 2)] }).map((o) => o.label);
    expect(labels).toEqual(['Volume', 'Pan', 'Reverb', 'Reverb 2']);
  });

  it('a lane\'s parameter resolves to its name and scale', () => {
    expect(laneParamInfo({}, 'volume')).toMatchObject({ label: 'Volume', kind: 'db', scale: DB_ENVELOPE_SCALE });
    expect(laneParamInfo({}, 'pan')).toMatchObject({ label: 'Pan', kind: 'pan', scale: PAN_ENVELOPE_SCALE });
    const wet = laneParamInfo({ effects: [fx('Reverb', 1)] }, 'fx:1:wet')!;
    expect(wet).toMatchObject({ label: 'Reverb: Wet/Dry', kind: 'linear', min: 0, max: 100 });
    expect(wet.scale.rest).toBe(100);
    expect(wet.scale.format(50)).toBe('50%');
    // The same scale object each time: the envelope parts bind to it
    expect(laneParamInfo({ effects: [fx('Reverb', 1)] }, 'fx:1:wet')!.scale).toBe(wet.scale);
  });

  it('a parameter of an effect that is not on the track resolves to nothing', () => {
    expect(laneParamInfo({ effects: [fx('Reverb', 1)] }, 'fx:2:wet')).toBeNull();
    expect(laneParamInfo({ effects: [fx('Reverb', 1)] }, 'fx:1:nope')).toBeNull();
    expect(laneParamInfo({}, 'fx:1:wet')).toBeNull();
  });

  it('effects without an instance id get one, unique on the track; the rest keep theirs', () => {
    const out = withEffectInstanceIds([fx('Reverb'), fx('Limiter', 4), fx('Reverb')]);
    expect(out.map((e) => e.instanceId)).toEqual([5, 4, 6]);
    const same = [fx('Reverb', 1)];
    expect(withEffectInstanceIds(same)).toBe(same);
  });

  it('a save keeps effect-parameter lanes and curves', () => {
    const out = readTrackAutomation([{ id: 1, param: 'fx:1:wet' }], { 'fx:1:wet': [{ time: 1, db: 40 }], bogus: [{ time: 0, db: 0 }] });
    expect(out.automationLanes).toEqual([{ id: 1, param: 'fx:1:wet' }]);
    expect(Object.keys(out.automation!)).toEqual(['fx:1:wet']);
  });
});

// WHAT THE ENGINE CAN PLAY: only the Reverb's Wet/Dry is a value its node
// can ramp (its decay and pre-delay rebuild the reverb; the Compressor and
// Limiter process no audio in this prototype)
describe('the effect automation the engine plays', () => {
  it('is each enabled Reverb\'s Wet/Dry: where it is in the chain, and its curve (none = empty)', () => {
    const track = {
      effects: [fx('Limiter', 1), fx('Reverb', 2), { ...fx('Reverb', 3), enabled: false }, fx('Reverb', 4)],
      automation: { 'fx:2:wet': [{ time: 1, db: 20 }], 'fx:3:wet': [{ time: 1, db: 5 }], 'fx:2:decay': [{ time: 0, db: 3 }], 'fx:1:threshold': [{ time: 0, db: -3 }] },
    };
    expect(playableEffectAutomation(track)).toEqual([
      { effectIndex: 1, paramId: 'wet', points: [{ time: 1, db: 20 }] },
      { effectIndex: 3, paramId: 'wet', points: [] },
    ]);
  });

  it('a track with no effects plays none', () => {
    expect(playableEffectAutomation({})).toEqual([]);
  });
});

// CONTROLS FOLLOW THEIR AUTOMATION (2026-12-15, "I was expecting the pan
// knob … to move"): what a parameter's curve says at a time — what its
// knob shows there
describe('a parameter\'s automated value at a time', () => {
  const track = { automation: { pan: [{ time: 2, db: -100 }, { time: 4, db: 100 }], 'fx:1:wet': [{ time: 1, db: 40 }] } };

  it('is linear between points, the first held before and the last after', () => {
    expect(automatedValue(track, 'pan', 0)).toBe(-100);
    expect(automatedValue(track, 'pan', 3)).toBe(0);
    expect(automatedValue(track, 'pan', 3.5)).toBe(50);
    expect(automatedValue(track, 'pan', 9)).toBe(100);
    expect(automatedValue(track, 'fx:1:wet', 7)).toBe(40);
  });

  it('is nothing for a parameter with no curve: the knob keeps its own value', () => {
    expect(automatedValue(track, 'volume', 1)).toBeUndefined();
    expect(automatedValue({}, 'pan', 1)).toBeUndefined();
    expect(automatedValue({ automation: { pan: [] } }, 'pan', 1)).toBeUndefined();
  });
});

// 2026-12-16, "Can we add a little pip next to the parameters that have
// been automated?"
describe('the picker marks the parameters that are automated', () => {
  const track = {
    effects: [fx('Reverb', 1), fx('Limiter', 2)],
    automation: {
      pan: [{ time: 1, db: -50 }],
      [effectParam(1, 'wet')]: [{ time: 0, db: 100 }, { time: 2, db: 0 }],
      // A curve with no points is not automation
      volume: [],
    },
  };

  it('a parameter whose curve has points is marked; one with no curve, or an empty one, is not', () => {
    const options = automationParamOptions(track);
    const byLabel = (label: string) => options.find((o) => o.label === label)!;
    expect(byLabel('Volume').marked).toBeFalsy();
    expect(byLabel('Pan').marked).toBe(true);
    const reverb = byLabel('Reverb').children!;
    expect(reverb.map((c) => [c.label, !!c.marked])).toEqual([['Decay', false], ['Pre-delay', false], ['Wet/Dry', true]]);
    expect(byLabel('Limiter').children!.some((c) => c.marked)).toBe(false);
  });

  it('a track with no automation marks nothing', () => {
    const options = automationParamOptions({ effects: [fx('Reverb', 1)] });
    expect(options.some((o) => o.marked || o.children?.some((c) => c.marked))).toBe(false);
  });
});

