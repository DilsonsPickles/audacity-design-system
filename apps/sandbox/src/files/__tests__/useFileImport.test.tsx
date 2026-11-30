import { renderHook, act, cleanup } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DecodeCache, type AudioFileItem } from '../decodeAudio';
import { useFileImport, importFailureText } from '../useFileImport';
import type { TracksState, TracksAction } from '../../contexts/TracksContext';

const show = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), progress: vi.fn(() => 't'), updateProgress: vi.fn(), dismiss: vi.fn() }));
vi.mock('@audacity-ui/components', () => ({ toast: show }));
afterEach(() => { cleanup(); vi.clearAllMocks(); });

const buffer = (duration = 2) => ({ duration, numberOfChannels: 1, sampleRate: 44100, getChannelData: () => new Float32Array(8) }) as unknown as AudioBuffer;
const item = (name: string): AudioFileItem => ({ key: name, name, read: async () => new ArrayBuffer(1) });

describe('DecodeCache', () => {
  it('decodes a file once, remembers its duration, forgets a failure', async () => {
    const decode = vi.fn(async () => buffer(3));
    const cache = new DecodeCache(decode);
    await Promise.all([cache.get(item('a')), cache.get(item('a'))]);
    expect(decode).toHaveBeenCalledTimes(1);
    expect(cache.durationOf('a')).toBe(3);
    const bad = new DecodeCache(vi.fn().mockRejectedValueOnce(new Error('no')).mockResolvedValueOnce(buffer()));
    await expect(bad.get(item('a'))).rejects.toThrow();
    await expect(bad.get(item('a'))).resolves.toBeTruthy();
  });
  it('lets go of the oldest past half an hour, never the newest', async () => {
    const decode = vi.fn(async () => buffer(1500));
    const cache = new DecodeCache(decode);
    await cache.get(item('a')); await cache.get(item('b')); await cache.get(item('b'));
    expect(decode).toHaveBeenCalledTimes(2);
    await cache.get(item('a'));
    expect(decode).toHaveBeenCalledTimes(3);
  });
});

describe('useFileImport', () => {
  const setup = () => {
    const actions: TracksAction[] = [];
    const state = { tracks: [{ id: 5, name: 'Drums', height: 114, clips: [] }] } as unknown as TracksState;
    const addClipBuffer = vi.fn();
    const hook = renderHook((p: { state: TracksState; projectId: string }) => useFileImport({
      ...p, dispatch: (a) => actions.push(a), audioManagerRef: { current: { addClipBuffer } } as never,
    }), { initialProps: { state, projectId: 'p' } });
    return { actions, hook, state, addClipBuffer };
  };
  const decodeOk = (hook: ReturnType<typeof setup>['hook']) => vi.spyOn(hook.result.current.cache, 'get');

  it('places every readable file in one undo step and names the one that failed', async () => {
    const { actions, hook, addClipBuffer } = setup();
    decodeOk(hook).mockResolvedValueOnce(buffer()).mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(buffer());
    await act(() => hook.result.current.placeFiles([item('a.wav'), item('bad.wav'), item('c.wav')], { trackIndex: 0, time: 1 }));
    expect(actions.map((a) => a.type)).toEqual(['BEGIN_UNDO_GESTURE', 'UPDATE_TRACK', 'ADD_CLIP', 'ADD_CLIP', 'END_UNDO_GESTURE']);
    expect(new Set(addClipBuffer.mock.calls.map((c) => c[0])).size).toBe(2);
    expect(show.success).toHaveBeenCalledWith('Audio imported', '2 files on Drums');
    expect(show.error).toHaveBeenCalledWith('Import failed', 'bad.wav could not be read as audio');
    expect(show.dismiss).toHaveBeenCalledWith('t');
  });
  it('follows the track it was dropped on when rows move while it decodes', async () => {
    const { actions, hook, state } = setup();
    let done!: (b: AudioBuffer) => void;
    decodeOk(hook).mockReturnValueOnce(new Promise((r) => { done = r; }));
    const placing = hook.result.current.placeFiles([item('a.wav')], { trackIndex: 0, time: 0 });
    hook.rerender({ state: { ...state, tracks: [{ ...state.tracks[0], id: 9, name: 'New' }, ...state.tracks] }, projectId: 'p' });
    await act(async () => { done(buffer()); await placing; });
    expect(actions.find((a) => a.type === 'ADD_CLIP')).toMatchObject({ payload: { trackIndex: 1 } });
  });
  it('adds nothing to another project, and says so when nothing dropped was audio', async () => {
    const { actions, hook, state } = setup();
    let done!: (b: AudioBuffer) => void;
    decodeOk(hook).mockReturnValueOnce(new Promise((r) => { done = r; }));
    const placing = hook.result.current.placeFiles([item('a.wav')], { trackIndex: 0, time: 0 });
    hook.rerender({ state, projectId: 'other' });
    await act(async () => { done(buffer()); await placing; });
    await act(() => hook.result.current.placeFiles([], { trackIndex: 0, time: 0 }));
    expect(actions).toEqual([]);
    expect(show.error).toHaveBeenCalledWith('Import failed', 'There are no audio files in what you dropped');
  });
  it('words a failure', () => {
    expect(importFailureText(['a', 'b'], 2)).toBe('None of the files could be read as audio');
    expect(importFailureText(['a', 'b'], 5)).toBe('2 of 5 files could not be read as audio');
  });
});
