import { render, cleanup, fireEvent, act } from '@testing-library/react';
import { describe, it, expect, afterEach, vi } from 'vitest';
import React from 'react';
import { TrackControlPanel } from '../TrackControlPanel';
import { ThemeProvider } from '../../ThemeProvider/ThemeProvider';
import { AccessibilityProfileProvider } from '../../contexts/AccessibilityProfileContext';

afterEach(cleanup);

const panel = (props: Record<string, unknown>) => render(
  <ThemeProvider>
    <AccessibilityProfileProvider initialProfileId="au4-tab-groups">
      <TrackControlPanel trackName="Mono 1" {...props} />
    </AccessibilityProfileProvider>
  </ThemeProvider>,
).container;

describe('TrackControlPanel — the stroke round a track\'s header (2026-12-07)', () => {
  it('a track\'s header carries the stroke, which takes no clicks and is hidden from assistive tech', () => {
    const stroke = panel({}).querySelector('.track-control-panel__stroke');
    expect(stroke).not.toBeNull();
    expect(stroke!.getAttribute('aria-hidden')).toBe('true');
  });

  it('a group row has none', () => {
    expect(panel({ trackType: 'folder' }).querySelector('.track-control-panel__stroke')).toBeNull();
  });

  // "It's not looking great with multiple tracks selected": a run of
  // selected tracks wears ONE frame, so the header says which sides join
  it('says which selected neighbours it joins, so the frame can leave those sides open', () => {
    const root = (props: Record<string, unknown>) => panel(props).querySelector('.track-control-panel')!;
    expect(root({ state: 'active' }).className).not.toMatch(/--joins-/);
    const middle = root({ state: 'active', selectionJoinsAbove: true, selectionJoinsBelow: true });
    expect(middle.classList.contains('track-control-panel--joins-above')).toBe(true);
    expect(middle.classList.contains('track-control-panel--joins-below')).toBe(true);
    const first = root({ state: 'active', selectionJoinsBelow: true });
    expect(first.classList.contains('track-control-panel--joins-above')).toBe(false);
    expect(first.classList.contains('track-control-panel--joins-below')).toBe(true);
  });
});

// "We relied on down and up keys to move focus up and down… what if the
// User hasn't tabbed onto the tracks?" — with the blue gone, a header
// arrowed to after a CLICK showed nothing at all
describe('TrackControlPanel — a header reached with the ARROW KEYS is keyboard-focused, whatever the last pointer input (2026-12-07)', () => {
  const header = (onContainerFocusChange: (hasFocus: boolean) => void) =>
    panel({ onContainerFocusChange, tabIndex: -1 }).querySelector('.track-control-panel') as HTMLElement;

  it('the host\'s arrow navigation lands on it after a mouse press: it reports keyboard focus', () => {
    const onContainerFocusChange = vi.fn();
    const el = header(onContainerFocusChange);
    fireEvent.mouseDown(document); // the last input was the mouse…
    el.setAttribute('data-focus-from-nav', '1'); // …then an arrow key brought the focus here
    act(() => { el.focus(); });
    expect(onContainerFocusChange).toHaveBeenLastCalledWith(true);
    expect(el.hasAttribute('data-focus-from-nav')).toBe(false);
    fireEvent.keyDown(document, { key: 'Tab' });
  });

  it('a header focused by a click still reports none', () => {
    const onContainerFocusChange = vi.fn();
    const el = header(onContainerFocusChange);
    fireEvent.mouseDown(el);
    act(() => { el.focus(); });
    expect(onContainerFocusChange).toHaveBeenLastCalledWith(false);
    fireEvent.keyDown(document, { key: 'Tab' });
  });
});
