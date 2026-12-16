// @vitest-environment jsdom
/**
 * THE EXTENDED TRACK HEADER (2026-12-15): a lane is part of its track, so
 * it is divided from what is above it by the lane's 1px seam — the canvas
 * floor showing through, never a bright line — and its body lines up with
 * its row of the header card.
 */
import { describe, it, expect, afterEach, vi } from 'vitest';
import { render, cleanup, fireEvent } from '@testing-library/react';
import { PreferencesProvider, ThemeProvider } from '@audacity-ui/components';
import { lightTheme } from '@audacity-ui/tokens';
import { AutomationLanesCanvas } from '../AutomationLaneCanvas';

afterEach(cleanup);

// 2026-12-16, the lanes' HEADING ROW (a trial): the canvas keeps a blank
// strip level with it, and the lanes start under it
describe('the lanes\' heading strip in the canvas', () => {
  const draw = (lanes: { id: number; param?: 'volume' }[] | undefined) => render(
    <PreferencesProvider><ThemeProvider>
      <AutomationLanesCanvas lanes={lanes} headingHeight={24} automation={undefined} trackIndex={2} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} />
    </ThemeProvider></PreferencesProvider>,
  );

  it('is a blank strip at the track\'s foot, with the lane\'s seam, and the lanes start under it', () => {
    const { container } = draw([{ id: 1, param: 'volume' }, { id: 2 }]);
    const strip = container.querySelector('[data-automation-lanes-heading]') as HTMLElement;
    expect([strip.style.top, strip.style.height]).toEqual(['114px', '24px']);
    expect(strip.getAttribute('data-track-index')).toBe('2');
    const body = strip.firstElementChild as HTMLElement;
    expect([body.style.top, body.style.height]).toEqual(['1px', '23px']);
    expect(body.childElementCount).toBe(0);
    const lanes = Array.from(container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
    expect(lanes.map((l) => l.style.top)).toEqual(['138px', '202px']);
  });

  it('stays when the lanes are folded away, and is not there without a heading', () => {
    const folded = draw(undefined);
    expect(folded.container.querySelector('[data-automation-lanes-heading]')).not.toBeNull();
    expect(folded.container.querySelector('[data-automation-lane]')).toBeNull();
    cleanup();
    const { container } = render(
      <PreferencesProvider><ThemeProvider>
        <AutomationLanesCanvas lanes={[{ id: 1 }]} automation={undefined} trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} />
      </ThemeProvider></PreferencesProvider>,
    );
    expect(container.querySelector('[data-automation-lanes-heading]')).toBeNull();
  });
});

describe('a track\'s lanes in the canvas', () => {
  it('each lane keeps its 1px seam at its top and draws its body under it, with no border', () => {
    const { container } = render(
      <PreferencesProvider><ThemeProvider>
        <AutomationLanesCanvas
          lanes={[{ id: 1, param: 'volume' }, { id: 2 }]}
          automation={undefined}
          trackIndex={0}
          top={114}
          pixelsPerSecond={100}
          width={1000}
          dispatch={vi.fn()}
        />
      </ThemeProvider></PreferencesProvider>,
    );
    const lanes = Array.from(container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
    expect(lanes.map((l) => [l.style.top, l.style.height])).toEqual([['114px', '64px'], ['178px', '64px']]);
    for (const lane of lanes) {
      expect(lane.style.borderTop).toBe('');
      expect(lane.style.background).toBe('');
      const body = lane.querySelector('[data-automation-lane-body]') as HTMLElement;
      expect(body.style.top).toBe('1px');
      expect(body.style.height).toBe('63px');
    }
  });

  it('a selected track\'s lanes take the selected track tone', () => {
    const lanes = (selected: boolean) => {
      const { container } = render(
        <PreferencesProvider><ThemeProvider>
          <AutomationLanesCanvas lanes={[{ id: 1 }]} automation={undefined} trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} selected={selected} />
        </ThemeProvider></PreferencesProvider>,
      );
      const bg = (container.querySelector('[data-automation-lane-body]') as HTMLElement).style.background;
      cleanup();
      return bg;
    };
    expect(lanes(true)).not.toBe(lanes(false));
  });

  // EFFECT PARAMETERS (2026-12-15)
  it('a lane on an effect\'s parameter draws its line at the parameter\'s own value; with the effect gone it is empty', () => {
    const draw = (effects: { name: string; instanceId: number }[]) => {
      const { container } = render(
        <PreferencesProvider><ThemeProvider>
          <AutomationLanesCanvas lanes={[{ id: 1, param: 'fx:1:ratio' }]} automation={undefined} trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} effects={effects} />
        </ThemeProvider></PreferencesProvider>,
      );
      const body = container.querySelector('[data-automation-lane-body]') as HTMLElement;
      const out = {
        editor: !!body.querySelector('[data-automation-lane-editor]'),
        line: Array.from(body.querySelectorAll('path')).map((p) => p.getAttribute('d') ?? '').find((d) => d.startsWith('M 0,')),
      };
      cleanup();
      return out;
    };
    // 63px of lane, 5px clear at each end: ratio 4 of 1…20 sits 16/19 of the way down
    const y = 5 + (16 / 19) * 53;
    const withCompressor = draw([{ name: 'Compressor', instanceId: 1 }]);
    expect(withCompressor.editor).toBe(true);
    expect(withCompressor.line).toBe(`M 0,${y} L 1000,${y}`);
    expect(draw([])).toEqual({ editor: false, line: undefined });
  });

  // 2026-12-15, "We also want to be able to change the lane's line color"
  it('a lane with a colour draws its line and points in that colour; without one, the envelope\'s own', () => {
    const { container } = render(
      <PreferencesProvider><ThemeProvider theme={lightTheme}>
        <AutomationLanesCanvas
          lanes={[{ id: 1, param: 'volume', color: 'red' }, { id: 2, param: 'volume' }]}
          automation={{ volume: [{ time: 1, db: 0 }] }}
          trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()}
        />
      </ThemeProvider></PreferencesProvider>,
    );
    const strokes = Array.from(container.querySelectorAll('[data-automation-lane-body]')).map((lane) =>
      Array.from(lane.querySelectorAll('path')).find((p) => (p.getAttribute('d') ?? '').startsWith('M 0,'))?.getAttribute('stroke'));
    expect(strokes).toEqual([lightTheme.audio.clip.red.header, lightTheme.audio.envelope.line]);
    expect(container.querySelector('[data-automation-lane]')?.getAttribute('data-lane-colour')).toBe('red');
  });

  // 2026-12-16, "can we try adding a ghost clip on each lane so that the User
  // has a reference to the audio? Perhaps it can be a toggle in settings?"
  describe('ghost clips', () => {
    const clips = [
      { id: 7, name: 'Take', start: 1, duration: 2, waveform: [0, 0.5, -0.5], envelopePoints: [] },
      { id: 8, name: 'Take 2', start: 4, duration: 1, waveform: [0, 0.2], envelopePoints: [], ownColor: 'red' as const },
    ];
    const draw = () => render(
      <PreferencesProvider><ThemeProvider>
        <AutomationLanesCanvas
          lanes={[{ id: 1, param: 'volume' }, { id: 2 }, { id: 3, param: 'pan', height: 100 }]}
          automation={undefined}
          trackIndex={0}
          top={114}
          pixelsPerSecond={100}
          width={1000}
          dispatch={vi.fn()}
          clips={clips}
          trackColor="violet"
        />
      </ThemeProvider></PreferencesProvider>,
    );
    afterEach(() => localStorage.clear());

    it('every lane — an empty one too — draws the track\'s clips behind its line, where the line\'s time is, as tall as its body', () => {
      const { container } = draw();
      const lanes = Array.from(container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
      for (const lane of lanes) {
        const ghosts = Array.from(lane.querySelectorAll<HTMLElement>('[data-lane-clip-ghost]'));
        expect(ghosts.map((g) => g.getAttribute('data-lane-clip-ghost'))).toEqual(['7', '8']);
        expect(ghosts.map((g) => g.querySelector('.clip-body')?.getAttribute('data-color'))).toEqual(['violet', 'red']);
        // The line's own origin: the content's left offset
        expect((lane.querySelector('[data-lane-ghosts]') as HTMLElement).style.left).toBe('12px');
      }
      expect((lanes[0].querySelector('[data-lane-clip-ghost]') as HTMLElement).style.height).toBe('63px');
      expect((lanes[2].querySelector('[data-lane-clip-ghost]') as HTMLElement).style.height).toBe('99px');
      // Behind the line: before it in the body
      const body = lanes[0].querySelector('[data-automation-lane-body]') as HTMLElement;
      expect(body.firstElementChild?.hasAttribute('data-lane-ghosts')).toBe(true);
      expect(body.querySelector('[data-automation-lane-editor]')).toBeTruthy();
    });

    it('with the preference off there are none', () => {
      localStorage.setItem('audacity-preferences', JSON.stringify({ showLaneGhostClips: false }));
      const { container } = draw();
      expect(container.querySelector('[data-lane-clip-ghost]')).toBeNull();
      expect(container.querySelectorAll('[data-automation-lane]')).toHaveLength(3);
    });

    it('in the classic clip style the ghosts are classic clips too', () => {
      localStorage.setItem('audacity-preferences', JSON.stringify({ clipStyle: 'classic' }));
      const { container } = draw();
      expect(container.querySelector('[data-lane-clip-ghost] .clip-body')?.getAttribute('data-color')).toBe('classic');
    });

    it('a host that passes no clips draws none', () => {
      const { container } = render(
        <PreferencesProvider><ThemeProvider>
          <AutomationLanesCanvas lanes={[{ id: 1, param: 'volume' }]} automation={undefined} trackIndex={0} top={114} pixelsPerSecond={100} width={1000} dispatch={vi.fn()} />
        </ThemeProvider></PreferencesProvider>,
      );
      expect(container.querySelector('[data-lane-ghosts]')).toBeNull();
    });
  });

  // 2026-12-16, "clearing envelope points… as well as right clicking in the
  // automation lane"
  describe('a right-click in a lane', () => {
    const draw = (automation: Record<string, { time: number; db: number }[]> | undefined, onOuterMenu = vi.fn()) => {
      const dispatch = vi.fn();
      const utils = render(
        <PreferencesProvider><ThemeProvider>
          <div onContextMenu={onOuterMenu}>
            <AutomationLanesCanvas lanes={[{ id: 1, param: 'volume' }, { id: 2 }]} automation={automation} trackIndex={3} top={114} pixelsPerSecond={100} width={1000} dispatch={dispatch} />
          </div>
        </ThemeProvider></PreferencesProvider>,
      );
      const lanes = Array.from(utils.container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
      return { ...utils, dispatch, lanes, onOuterMenu };
    };
    const item = () => Array.from(document.querySelectorAll<HTMLElement>('.context-menu-item')).find((i) => i.textContent?.includes('Clear envelope points'));

    it('opens the lane\'s own menu — nothing behind it gets the click — and Clear envelope points empties that lane\'s curve', () => {
      const { lanes, dispatch, onOuterMenu } = draw({ volume: [{ time: 1, db: -6 }, { time: 2, db: 0 }] });
      fireEvent.contextMenu(lanes[0], { clientX: 300, clientY: 150 });
      expect(onOuterMenu).not.toHaveBeenCalled();
      expect(item()!.getAttribute('aria-disabled')).toBe('false');
      fireEvent.click(item()!);
      expect(dispatch).toHaveBeenCalledWith({ type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 3, param: 'volume', points: [] } });
      expect(item()).toBeUndefined();
    });

    it('a lane with no points, and an empty lane, show it dimmed', () => {
      const { lanes, dispatch } = draw(undefined);
      for (const lane of lanes) {
        fireEvent.contextMenu(lane, { clientX: 300, clientY: 150 });
        expect(item()!.getAttribute('aria-disabled')).toBe('true');
        fireEvent.click(item()!);
        fireEvent.keyDown(document, { key: 'Escape' });
      }
      expect(dispatch).not.toHaveBeenCalled();
    });
  });
});

// 2026-12-16, "fighting the urge to click a lane to select it": a click in
// a lane, OFF its line, selects the lane; on the line it edits, as before.
describe('selecting a lane in the canvas', () => {
  const draw = (selectedLaneId?: number) => {
    const dispatch = vi.fn();
    const utils = render(
      <PreferencesProvider><ThemeProvider>
        <AutomationLanesCanvas lanes={[{ id: 1, param: 'volume' }, { id: 2 }]} selectedLaneId={selectedLaneId} automation={undefined} trackIndex={3} top={114} pixelsPerSecond={100} width={1000} dispatch={dispatch} />
      </ThemeProvider></PreferencesProvider>,
    );
    const lanes = Array.from(utils.container.querySelectorAll('[data-automation-lane]')) as HTMLElement[];
    return { ...utils, dispatch, lanes };
  };
  const selects = (dispatch: ReturnType<typeof vi.fn>) => dispatch.mock.calls.map(([a]) => a).filter((a) => a.type === 'SELECT_AUTOMATION_LANE');

  it('a click off the line selects that lane — an empty lane too', () => {
    const { lanes, dispatch } = draw();
    for (const lane of lanes) {
      fireEvent.mouseDown(lane, { button: 0, clientX: 300, clientY: 5 });
      fireEvent.mouseUp(document, { clientX: 300, clientY: 5 });
      fireEvent.click(lane, { clientX: 300, clientY: 5 });
    }
    expect(selects(dispatch).map((a) => a.payload)).toEqual([{ trackIndex: 3, laneId: 1 }, { trackIndex: 3, laneId: 2 }]);
  });

  it('a click ON the line adds a point and selects nothing', () => {
    const { lanes, dispatch } = draw();
    const editor = lanes[0].querySelector('[data-automation-lane-editor] > div') as HTMLElement;
    // 0 dB on a 63px body (60 usable px): (60/72)³ of the way up
    const y = 60 - ((60 / 72) ** 3) * 60;
    fireEvent.mouseDown(editor, { button: 0, clientX: 300, clientY: y });
    fireEvent.mouseUp(document, { clientX: 300, clientY: y });
    fireEvent.click(editor, { clientX: 300, clientY: y });
    expect(dispatch.mock.calls.some(([a]) => a.type === 'SET_AUTOMATION_POINTS')).toBe(true);
    expect(selects(dispatch)).toEqual([]);
  });

  it('a right or middle click selects nothing, and the selected lane is marked', () => {
    const { lanes, dispatch } = draw(2);
    fireEvent.mouseDown(lanes[0], { button: 2, clientX: 300, clientY: 5 });
    fireEvent.click(lanes[0], { button: 2, clientX: 300, clientY: 5 });
    expect(selects(dispatch)).toEqual([]);
    expect(lanes.map((l) => l.hasAttribute('data-lane-selected'))).toEqual([false, true]);
  });
});

