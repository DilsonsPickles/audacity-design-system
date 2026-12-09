import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, cleanup } from '@testing-library/react';
import type { AudioPlaybackManager } from '@audacity-ui/audio';
import { useAudioRecovery, type UseAudioRecoveryDeps } from '../useAudioRecovery';
import { forgetProjectAudio, markClipAudioSafe } from '../../utils/audioRecovery';
import type { Track } from '../../contexts/TracksContext';

// THE RECOVERY FOLDER (2026-12-09): soon after the tracks change, a clip's
// audio that is in no file is written to the shell's recovery folder — once.
const write = vi.fn(async (_project: string, _clip: string, _bytes: Uint8Array) => {});
const held = new Set<string>();
const manager = {
  clipBufferIds: () => [...held],
  exportClipBufferAsWav: (id: string | number) => (held.has(String(id)) ? new Uint8Array([Number(id)]).buffer : null),
} as unknown as AudioPlaybackManager; // justified: the two methods the hook calls
const tracksWith = (...clipIds: number[]) => [{ id: 1, name: 'T', clips: clipIds.map((id) => ({ id })) }] as unknown as Track[]; // justified: only clip ids are read
const deps = (over: Partial<UseAudioRecoveryDeps> = {}): UseAudioRecoveryDeps => ({
  currentProjectId: 'p', tracks: tracksWith(50), audioManagerRef: { current: manager }, isRecording: false, enabled: true, ...over,
});
const settle = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => {
  vi.useFakeTimers();
  write.mockClear(); held.clear(); held.add('50');
  forgetProjectAudio('p'); forgetProjectAudio('q');
  window.electronProjectFiles = { recoveryWrite: write } as unknown as Window['electronProjectFiles']; // justified: the one method the hook calls
});
afterEach(() => { cleanup(); vi.useRealTimers(); delete window.electronProjectFiles; });

describe('useAudioRecovery', () => {
  it('a new clip\'s audio is written shortly after the tracks change, and only once', async () => {
    const { rerender } = renderHook((d: UseAudioRecoveryDeps) => useAudioRecovery(d), { initialProps: deps() });
    await settle(799);
    expect(write).not.toHaveBeenCalled();
    await settle(10);
    expect(write).toHaveBeenCalledTimes(1);
    expect(write.mock.calls[0].slice(0, 2)).toEqual(['p', '50']);
    rerender(deps({ tracks: tracksWith(50) }));
    await settle(1000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('audio that came from the project\'s file is not written', async () => {
    markClipAudioSafe('p', ['50']);
    renderHook(() => useAudioRecovery(deps()));
    await settle(1000);
    expect(write).not.toHaveBeenCalled();
  });

  it('nothing is written while recording; the take is written once it has stopped', async () => {
    const { rerender } = renderHook((d: UseAudioRecoveryDeps) => useAudioRecovery(d), { initialProps: deps({ isRecording: true }) });
    await settle(2000);
    expect(write).not.toHaveBeenCalled();
    rerender(deps({ isRecording: false }));
    await settle(1000);
    expect(write).toHaveBeenCalledTimes(1);
  });

  it('a project left before the delay has its audio written as it is left', async () => {
    const { rerender } = renderHook((d: UseAudioRecoveryDeps) => useAudioRecovery(d), { initialProps: deps() });
    await settle(100);
    rerender(deps({ currentProjectId: 'q', tracks: tracksWith() }));
    await settle(0);
    expect(write.mock.calls.map((c) => c.slice(0, 2))).toEqual([['p', '50']]);
  });

  it('off for a cloud project, and in a shell with no recovery folder', async () => {
    renderHook(() => useAudioRecovery(deps({ enabled: false })));
    await settle(1000);
    delete window.electronProjectFiles;
    renderHook(() => useAudioRecovery(deps()));
    await settle(1000);
    expect(write).not.toHaveBeenCalled();
  });
});
