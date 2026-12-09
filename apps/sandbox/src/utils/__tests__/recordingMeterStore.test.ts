import { describe, it, expect, beforeEach, vi } from 'vitest';
import { recordingMeters } from '../recordingMeterStore';

beforeEach(() => recordingMeters.reset());

describe('the recording meter store', () => {
  it('starts silent', () => {
    expect(recordingMeters.get()).toEqual({ level: 0, peak: 0, recentPeak: 0 });
  });

  it('a reading replaces the level and the recent peak, and the peak only ever rises', () => {
    recordingMeters.set(40, 60, 55);
    recordingMeters.set(20, 30, 50);
    expect(recordingMeters.get()).toEqual({ level: 20, peak: 60, recentPeak: 50 });
  });

  it('tells its listeners of a new reading', () => {
    const heard = vi.fn();
    const stop = recordingMeters.subscribe(heard);
    recordingMeters.set(10, 10, 10);
    expect(heard).toHaveBeenCalledTimes(1);
    stop();
    recordingMeters.set(20, 20, 20);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it('THE SAME READING AGAIN TELLS NO ONE: a silent mic at 60 a second costs nothing', () => {
    recordingMeters.set(0, 0, 0);
    const heard = vi.fn();
    recordingMeters.subscribe(heard);
    const before = recordingMeters.get();
    for (let i = 0; i < 60; i++) recordingMeters.set(0, 0, 0);
    expect(heard).not.toHaveBeenCalled();
    expect(recordingMeters.get()).toBe(before);
  });

  it('reset goes back to silence, the peak too, and says so once', () => {
    recordingMeters.set(40, 120, 55);
    const heard = vi.fn();
    recordingMeters.subscribe(heard);
    recordingMeters.reset();
    recordingMeters.reset();
    expect(recordingMeters.get()).toEqual({ level: 0, peak: 0, recentPeak: 0 });
    expect(heard).toHaveBeenCalledTimes(1);
  });
});
