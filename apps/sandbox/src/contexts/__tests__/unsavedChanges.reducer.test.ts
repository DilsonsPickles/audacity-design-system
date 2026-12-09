import { describe, it, expect } from 'vitest';
import { tracksReducer, initialState, hasUnsavedChanges, type Track, type TracksState } from '../TracksContext';

// UNSAVED CHANGES FOLLOW THE UNDO STACK (2026-12-09, projects are files):
// a project is unsaved when the document is not the one last saved —
// Audacity 3's rule (the undo position against the saved position). An
// edit makes it unsaved; undoing back to the saved document makes it clean
// again; selecting, focusing and resizing tracks are not edits.

const seed = (): TracksState => ({
  ...initialState,
  tracks: [{ id: 1, name: 'T', clips: [{ id: 1, name: 'A', start: 0, duration: 4, envelopePoints: [] } as Track['clips'][number]] }],
});
const setFade = (s: TracksState, seconds: number) => tracksReducer(s, { type: 'SET_CLIP_FADE', payload: { trackIndex: 0, clipId: 1, side: 'in', seconds } });
const run = (s: TracksState, type: 'UNDO' | 'REDO' | 'MARK_SAVED' | 'MARK_UNSAVED' | 'BEGIN_UNDO_GESTURE' | 'END_UNDO_GESTURE' | 'CANCEL_UNDO_GESTURE') => tracksReducer(s, { type });

describe('unsaved changes', () => {
  it('a project as it opens is clean, and an edit makes it unsaved', () => {
    let s = seed();
    expect(hasUnsavedChanges(s)).toBe(false);
    s = setFade(s, 1);
    expect(hasUnsavedChanges(s)).toBe(true);
  });

  it('saving makes it clean; the next edit makes it unsaved again', () => {
    let s = run(setFade(seed(), 1), 'MARK_SAVED');
    expect(hasUnsavedChanges(s)).toBe(false);
    s = setFade(s, 2);
    expect(hasUnsavedChanges(s)).toBe(true);
  });

  it('undoing back to the saved document is clean again, and redoing past it is not', () => {
    let s = run(setFade(seed(), 1), 'MARK_SAVED');
    s = setFade(s, 2);
    s = run(s, 'UNDO');
    expect(hasUnsavedChanges(s)).toBe(false);
    s = run(s, 'REDO');
    expect(hasUnsavedChanges(s)).toBe(true);
    s = run(run(s, 'UNDO'), 'UNDO');
    expect(hasUnsavedChanges(s)).toBe(true);
    s = run(s, 'REDO');
    expect(hasUnsavedChanges(s)).toBe(false);
  });

  it('undo then a different edit is unsaved, though the stack is as deep as when it was saved', () => {
    let s = run(setFade(seed(), 1), 'MARK_SAVED');
    s = run(s, 'UNDO');
    s = setFade(s, 3);
    expect(s.past).toHaveLength(1);
    expect(hasUnsavedChanges(s)).toBe(true);
  });

  it('selecting, focusing and resizing a track are not edits', () => {
    let s = run(setFade(seed(), 1), 'MARK_SAVED');
    s = tracksReducer(s, { type: 'SELECT_CLIP', payload: { trackIndex: 0, clipId: 1 } });
    s = tracksReducer(s, { type: 'SET_FOCUSED_TRACK', payload: 0 });
    s = tracksReducer(s, { type: 'UPDATE_TRACK_HEIGHT', payload: { index: 0, height: 200 } });
    expect(hasUnsavedChanges(s)).toBe(false);
  });

  it('a second step of one drag, after a save in between, is still an edit', () => {
    let s = setFade(seed(), 1);
    s = run(s, 'MARK_SAVED');
    const coalesced = tracksReducer({ ...s, lastUndoCoalesceGroup: 'clip-drag', lastUndoTimestamp: Date.now() },
      { type: 'MOVE_CLIP', payload: { clipId: 1, fromTrackIndex: 0, toTrackIndex: 0, newStartTime: 2 } });
    expect(coalesced.past).toHaveLength(s.past.length);
    expect(hasUnsavedChanges(coalesced)).toBe(true);
  });

  it('a dialog\'s live preview: applied is one edit, cancelled is none', () => {
    const saved = run(seed(), 'MARK_SAVED');
    const applied = run(setFade(run(saved, 'BEGIN_UNDO_GESTURE'), 2), 'END_UNDO_GESTURE');
    expect(hasUnsavedChanges(applied)).toBe(true);
    expect(hasUnsavedChanges(run(applied, 'UNDO'))).toBe(false);
    const cancelled = run(setFade(run(saved, 'BEGIN_UNDO_GESTURE'), 2), 'CANCEL_UNDO_GESTURE');
    expect(hasUnsavedChanges(cancelled)).toBe(false);
  });

  it('a project brought back with edits it never saved is unsaved until it is saved', () => {
    let s = run(seed(), 'MARK_UNSAVED');
    expect(hasUnsavedChanges(s)).toBe(true);
    s = run(setFade(s, 1), 'UNDO');
    expect(hasUnsavedChanges(s)).toBe(true);
    expect(hasUnsavedChanges(run(s, 'MARK_SAVED'))).toBe(false);
  });
});
