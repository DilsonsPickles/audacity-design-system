import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, createEvent, fireEvent, render } from '@testing-library/react';
import { FILE_DRAG_TYPE, setDraggedFiles } from '../fileDrag';
import { rowAtY, useFileDrop, useGuardStrayFileDrops, type UseFileDropOptions } from '../useFileDrop';
import type { Track } from '../../contexts/TracksContext';

afterEach(() => { cleanup(); setDraggedFiles([]); });

const TRACKS: Track[] = [{ id: 1, name: 'A', height: 100, clips: [] }, { id: 2, name: 'L', type: 'label', height: 50, clips: [] }];
const panelFile = (name: string) => ({ key: name, name, read: async () => new ArrayBuffer(0) });

function setup(over: Partial<UseFileDropOptions> = {}) {
  const onDrop = vi.fn();
  function Host() {
    const ref = React.useRef<HTMLDivElement>(null);
    useGuardStrayFileDrops();
    const { preview, handlers } = useFileDrop({
      containerRef: ref, tracks: TRACKS, pixelsPerSecond: 10, leftPadding: 12, topGap: 2, trackGap: 2, defaultTrackHeight: 114,
      snapEnabled: false, snapTime: (t) => Math.round(t), alignTime: () => null, onDrop, ...over,
    });
    return <div ref={ref} data-canvas {...handlers}>{preview?.ghosts.map((g, i) => <i key={i} data-ghost={`${g.left},${g.top},${g.width}`} />)}</div>;
  }
  const { container } = render(<Host />);
  const el = container.querySelector('[data-canvas]') as HTMLElement;
  const send = (type: 'dragOver' | 'drop', x: number, y: number, dt: object, init = {}) => {
    const event = createEvent[type](el, { clientX: x, clientY: y, ...init });
    Object.defineProperty(event, 'dataTransfer', { value: dt });
    for (const [k, v] of Object.entries({ clientX: x, clientY: y, ...init })) Object.defineProperty(event, k, { value: v });
    fireEvent(el, event);
    return event;
  };
  return { el, container, send, onDrop };
}
const panelDrag = () => ({ types: [FILE_DRAG_TYPE], items: [], files: [], dropEffect: '' });

describe('useFileDrop', () => {
  it('a lane takes the files at the pointer’s time', () => {
    const t = setup();
    setDraggedFiles([panelFile('a.wav')]);
    t.send('drop', 62, 50, panelDrag());
    expect(t.onDrop).toHaveBeenCalledWith([expect.objectContaining({ name: 'a.wav' })], { trackIndex: 0, time: 5 });
  });
  it('a label row and the space below the tracks mean new tracks', () => {
    const t = setup();
    setDraggedFiles([panelFile('a.wav')]);
    t.send('drop', 62, 120, panelDrag());
    t.send('drop', 62, 400, panelDrag());
    expect(t.onDrop.mock.calls.map((c) => c[1].trackIndex)).toEqual([null, null]);
  });
  it('snaps to the grid while snapping is on, and Shift inverts it', () => {
    const t = setup({ snapEnabled: true, alignTime: () => 99 });
    setDraggedFiles([panelFile('a.wav')]);
    t.send('drop', 56, 50, panelDrag());
    t.send('drop', 56, 50, panelDrag(), { shiftKey: true });
    expect(t.onDrop.mock.calls.map((c) => c[1].time)).toEqual([4, 4.4]);
  });
  it('the landing is drawn while the files are over it', () => {
    const t = setup();
    setDraggedFiles([panelFile('a.wav'), panelFile('b.wav')]);
    t.send('dragOver', 62, 400, panelDrag());
    expect([...t.container.querySelectorAll('[data-ghost]')].map((g) => g.getAttribute('data-ghost'))).toEqual(['62,156,96', '62,272,96']);
    t.send('drop', 62, 400, panelDrag());
    expect(t.container.querySelector('[data-ghost]')).toBeNull();
  });
  it('takes the audio out of a desktop drop and leaves the rest', () => {
    const t = setup();
    t.send('drop', 62, 50, { types: ['Files'], items: [], files: [new File(['x'], 'b.flac'), new File(['x'], 'c.txt')] });
    expect(t.onDrop.mock.calls[0][0].map((i: { name: string }) => i.name)).toEqual(['b.flac']);
  });
  it('another kind of drag is none of its business', () => {
    const t = setup();
    expect(t.send('dragOver', 62, 50, { types: ['text/plain'], items: [], files: [] }).defaultPrevented).toBe(false);
    expect(rowAtY(TRACKS, 103, 2, 2, 114)).toBeNull();
  });
  it('a file let go outside the canvas never replaces the app', () => {
    setup();
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { types: ['Files'] } });
    document.body.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });
});
