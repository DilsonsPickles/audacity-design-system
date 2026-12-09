import { describe, it, expect, beforeEach, vi } from 'vitest';
import { audioClipIds, clipsNeedingRecovery, markClipAudioSafe, forgetProjectAudio, recoverNewClipAudio } from '../audioRecovery';

// AUDIO IN NO PROJECT FILE YET IS KEPT IN THE RECOVERY FOLDER (2026-12-09):
// which clips' audio has still to be written there.
const tracks = [
  { id: 1, clips: [{ id: 10 }, { id: 11, sourceClipId: 10 }, { id: 12, sourceClipId: 99 }] },
  { id: 2, type: 'label', clips: [] },
  { id: 3, clips: [{ id: 30 }], midiClips: [{ id: 40 }] },
];

beforeEach(() => { forgetProjectAudio('p'); forgetProjectAudio('q'); });

describe('audio recovery', () => {
  it('the audio a project needs: each clip\'s own, and the clip a copy plays from', () => {
    expect(audioClipIds(tracks).sort()).toEqual(['10', '11', '12', '30', '99']);
    expect(audioClipIds([{ id: 1 }])).toEqual([]);
  });

  it('a clip needs writing when its audio is held and is not yet safe', () => {
    expect(clipsNeedingRecovery('p', tracks, ['10', '30', '77']).sort()).toEqual(['10', '30']);
  });

  it('audio that came from the file, or was already written, is safe — per project', () => {
    markClipAudioSafe('p', ['10']);
    expect(clipsNeedingRecovery('p', tracks, ['10', '30'])).toEqual(['30']);
    expect(clipsNeedingRecovery('q', tracks, ['10', '30']).sort()).toEqual(['10', '30']);
    forgetProjectAudio('p');
    expect(clipsNeedingRecovery('p', tracks, ['10', '30']).sort()).toEqual(['10', '30']);
  });

  it('writes each new clip once, as a WAV, and not again', async () => {
    const write = vi.fn(async (_project: string, _clip: string, _bytes: Uint8Array) => {});
    const source = { ids: () => ['10', '30'], wav: (id: string) => new Uint8Array([Number(id)]).buffer };
    expect(await recoverNewClipAudio(write, 'p', tracks, source)).toBe(2);
    expect(write.mock.calls.map((c) => [c[0], c[1], Array.from(c[2] as Uint8Array)])).toEqual([['p', '10', [10]], ['p', '30', [30]]]);
    expect(await recoverNewClipAudio(write, 'p', tracks, source)).toBe(0);
    expect(write).toHaveBeenCalledTimes(2);
  });

  it('a write that fails is tried again the next time', async () => {
    const write = vi.fn(async () => { throw new Error('disk full'); });
    const source = { ids: () => ['10'], wav: () => new Uint8Array([1]).buffer };
    expect(await recoverNewClipAudio(write, 'p', tracks, source)).toBe(0);
    expect(clipsNeedingRecovery('p', tracks, ['10'])).toEqual(['10']);
  });

  it('a clip whose audio cannot be had is skipped, not marked', async () => {
    const write = vi.fn(async () => {});
    expect(await recoverNewClipAudio(write, 'p', tracks, { ids: () => ['10'], wav: () => null })).toBe(0);
    expect(write).not.toHaveBeenCalled();
    expect(clipsNeedingRecovery('p', tracks, ['10'])).toEqual(['10']);
  });
});
