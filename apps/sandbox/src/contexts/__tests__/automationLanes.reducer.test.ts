/**
 * AUTOMATION LANES (2026-12-15): a track's automation is ONE CURVE PER
 * PARAMETER (`track.automation`), and its LANES are VIEWS of those curves —
 * as many as you like, any parameter, two lanes of one parameter showing and
 * editing the same line ("a second view of one curve", the user's pick).
 * Adding, editing, removing and re-pointing lanes are edits (undoable,
 * unsaved); hiding and resizing a lane are the view (never undone).
 */
import { describe, it, expect } from 'vitest';
import {
  tracksReducer,
  initialState,
  hasUnsavedChanges,
  type Track,
  type TracksState,
  type TracksAction,
} from '../TracksContext';

const seed = (): TracksState => ({
  ...initialState,
  tracks: [
    { id: 1, name: 'A', clips: [] as Track['clips'] },
    { id: 2, name: 'B', clips: [] as Track['clips'] },
  ],
});
const run = (s: TracksState, ...actions: TracksAction[]) => actions.reduce(tracksReducer, s);
const add = (param: 'volume' | 'pan' = 'volume'): TracksAction => ({ type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 0, param } });
const addEmpty: TracksAction = { type: 'ADD_AUTOMATION_LANE', payload: { trackIndex: 0 } };
const points = (p: { time: number; db: number }[], param: 'volume' | 'pan' = 'volume'): TracksAction => ({
  type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param, points: p },
});
const lanes = (s: TracksState, i = 0) => s.tracks[i].automationLanes ?? [];
const curve = (s: TracksState, param: 'volume' | 'pan' = 'volume', i = 0) => s.tracks[i].automation?.[param];

describe('automation lanes', () => {
  it('Add automation adds a lane for the parameter, shown, with an id of its own', () => {
    const s = run(seed(), add());
    expect(lanes(s)).toEqual([{ id: 1, param: 'volume' }]);
    expect(lanes(s, 1)).toEqual([]);
  });

  it('Add automation lane adds an EMPTY lane — no parameter until one is picked in its header', () => {
    const s = run(seed(), addEmpty, addEmpty);
    expect(lanes(s)).toEqual([{ id: 1 }, { id: 2 }]);
    const picked = run(s, { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 2, param: 'pan' } });
    expect(lanes(picked)).toEqual([{ id: 1 }, { id: 2, param: 'pan' }]);
  });

  it('an empty lane is removed like any other, and touches no curve', () => {
    const s = run(seed(), add(), points([{ time: 1, db: -6 }]), addEmpty,
      { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 0, laneId: 2 } });
    expect(lanes(s)).toEqual([{ id: 1, param: 'volume' }]);
    expect(curve(s)).toEqual([{ time: 1, db: -6 }]);
  });

  it('adds a lane EVERY time — as many as you like, the same parameter too', () => {
    const s = run(seed(), add(), add('pan'), add(), add());
    expect(lanes(s).map((l) => [l.id, l.param])).toEqual([[1, 'volume'], [2, 'pan'], [3, 'volume'], [4, 'volume']]);
  });

  it('two lanes of one parameter are one curve: an edit through either is the curve', () => {
    const s = run(seed(), add(), add(), points([{ time: 4, db: -6 }, { time: 1, db: 0 }]));
    expect(curve(s)).toEqual([{ time: 1, db: 0 }, { time: 4, db: -6 }]);
    expect(lanes(s)).toHaveLength(2);
  });

  it('an edit is undoable and unsaved; a drag is one undo step', () => {
    const s = run(seed(), add(), points([{ time: 1, db: 0 }]), points([{ time: 1, db: -3 }]), points([{ time: 1, db: -6 }]));
    expect(hasUnsavedChanges(s)).toBe(true);
    expect(curve(run(s, { type: 'UNDO' }))).toBeUndefined();
  });

  // NO LANE, NO AUTOMATION (2026-12-16): until then the old parameter's
  // points stayed and went on playing with no lane showing them
  it('a lane pointed at another parameter takes the old one\'s points away, as the last lane showing them', () => {
    const repoint: TracksAction = { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'pan' } };
    const s = run(seed(), add(), points([{ time: 1, db: -6 }]), repoint);
    expect(lanes(s)).toEqual([{ id: 1, param: 'pan' }]);
    expect(curve(s)).toBeUndefined();
    // One undo step: the lane is back on its parameter, points and all
    const back = run(s, { type: 'UNDO' });
    expect(lanes(back)).toEqual([{ id: 1, param: 'volume' }]);
    expect(curve(back)).toEqual([{ time: 1, db: -6 }]);
  });

  it('a lane pointed at another parameter leaves the old one\'s points while another lane shows them', () => {
    const s = run(seed(), add(), add(), points([{ time: 1, db: -6 }]),
      { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'pan' } });
    expect(lanes(s)).toEqual([{ id: 1, param: 'pan' }, { id: 2, param: 'volume' }]);
    expect(curve(s)).toEqual([{ time: 1, db: -6 }]);
  });

  it('removing a lane keeps the curve while another lane shows it, and clears it with the last', () => {
    const base = run(seed(), add(), add(), points([{ time: 1, db: -6 }]));
    const one = run(base, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 0, laneId: 1 } });
    expect(lanes(one).map((l) => l.id)).toEqual([2]);
    expect(curve(one)).toEqual([{ time: 1, db: -6 }]);
    const none = run(one, { type: 'REMOVE_AUTOMATION_LANE', payload: { trackIndex: 0, laneId: 2 } });
    expect(lanes(none)).toEqual([]);
    expect(curve(none)).toBeUndefined();
    expect(curve(run(none, { type: 'UNDO' }))).toEqual([{ time: 1, db: -6 }]);
  });

  it('a hidden lane keeps its curve, which still plays', () => {
    const s = run(seed(), add(), points([{ time: 1, db: -6 }]),
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 1, hidden: true } });
    expect(lanes(s)[0].hidden).toBe(true);
    expect(curve(s)).toEqual([{ time: 1, db: -6 }]);
  });

  it('hiding and resizing are the view: not undo steps, and an undo keeps them', () => {
    const base = run(seed(), add(), points([{ time: 1, db: -6 }]));
    const viewed = run(base,
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 1, hidden: true } },
      { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 0, laneId: 1, height: 90 } });
    expect(viewed.past.length).toBe(base.past.length);
    const undone = run(viewed, { type: 'UNDO' });
    expect(lanes(undone)[0]).toMatchObject({ hidden: true, height: 90 });
    expect(curve(undone)).toBeUndefined();
  });

  it('a lane is no taller than 400 and no shorter than 44', () => {
    const h = (height: number) => lanes(run(seed(), add(), { type: 'SET_AUTOMATION_LANE_HEIGHT', payload: { trackIndex: 0, laneId: 1, height } }))[0].height;
    expect(h(10)).toBe(44);
    expect(h(1000)).toBe(400);
  });

  it('lanes are refused on label tracks', () => {
    const s = { ...seed(), tracks: [{ id: 1, name: 'L', type: 'label' as const, clips: [] as Track['clips'] }] };
    expect(lanes(run(s, add()))).toEqual([]);
  });

  it('tracks read back from a save get their −∞ points back (JSON writes them as null)', () => {
    const saved = JSON.parse(JSON.stringify([{ id: 1, name: 'A', clips: [], automationLanes: [{ id: 1, param: 'volume' }], automation: { volume: [{ time: 2, db: -Infinity }, { time: 1, db: 0 }] } }]));
    expect(saved[0].automation.volume[0].db).toBeNull();
    const s = run(initialState, { type: 'SET_TRACKS', payload: saved });
    expect(curve(s)).toEqual([{ time: 1, db: 0 }, { time: 2, db: -Infinity }]);
    expect(lanes(s)).toEqual([{ id: 1, param: 'volume' }]);
  });

  it('a save from before (each lane holding its points) reads as lanes over curves', () => {
    const old = [{ id: 1, name: 'A', clips: [], automationLanes: [{ param: 'volume', points: [{ time: 1, db: -6 }], hidden: true }, { param: 'pan', points: [] }, { id: 9 }] }];
    const s = run(initialState, { type: 'SET_TRACKS', payload: old as unknown as Track[] });
    expect(lanes(s)).toEqual([{ id: 10, param: 'volume', hidden: true }, { id: 11, param: 'pan' }, { id: 9 }]);
    expect(curve(s)).toEqual([{ time: 1, db: -6 }]);
    expect(curve(s, 'pan')).toBeUndefined();
  });
});

// EFFECT PARAMETERS (2026-12-15, "Now give me effect parameters")
describe('effect parameters in lanes', () => {
  const reverb = { id: 'reverb', name: 'Reverb', enabled: true };
  const withReverb = () => run(seed(), { type: 'ADD_TRACK_EFFECT', payload: { trackIndex: 0, effect: reverb } });

  it('an effect added to a track gets an instance id, unique on the track', () => {
    const s = run(withReverb(), { type: 'ADD_TRACK_EFFECT', payload: { trackIndex: 0, effect: reverb } });
    expect(s.tracks[0].effects!.map((e) => e.instanceId)).toEqual([1, 2]);
  });

  it('a lane can be pointed at an effect\'s parameter, and its curve edited', () => {
    const s = run(withReverb(), addEmpty,
      { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'fx:1:wet' } },
      { type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'fx:1:wet', points: [{ time: 2, db: 30 }] } });
    expect(s.tracks[0].automationLanes).toEqual([{ id: 1, param: 'fx:1:wet' }]);
    expect(s.tracks[0].automation).toEqual({ 'fx:1:wet': [{ time: 2, db: 30 }] });
  });

  it('a parameter of an effect the track does not have is refused', () => {
    const s = run(withReverb(), addEmpty);
    expect(run(s, { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'fx:9:wet' } })).toBe(s);
    expect(run(s, { type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'fx:1:nope', points: [{ time: 0, db: 1 }] } })).toBe(s);
  });

  it('removing the effect empties the lanes that showed its parameters and drops their curves; the others stay', () => {
    const s = run(withReverb(), addEmpty, addEmpty,
      { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'fx:1:wet' } },
      { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 2, param: 'volume' } },
      { type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'fx:1:wet', points: [{ time: 2, db: 30 }] } },
      { type: 'SET_AUTOMATION_POINTS', payload: { trackIndex: 0, param: 'volume', points: [{ time: 1, db: -6 }] } },
      { type: 'REMOVE_TRACK_EFFECT', payload: { trackIndex: 0, effectIndex: 0 } });
    expect(s.tracks[0].automationLanes).toEqual([{ id: 1 }, { id: 2, param: 'volume' }]);
    expect(s.tracks[0].automation).toEqual({ volume: [{ time: 1, db: -6 }] });
  });

  it('reordering the chain moves no automation: the lane still names the same effect', () => {
    const s = run(withReverb(),
      { type: 'ADD_TRACK_EFFECT', payload: { trackIndex: 0, effect: { id: 'limiter', name: 'Limiter', enabled: true } } },
      addEmpty,
      { type: 'SET_AUTOMATION_LANE_PARAM', payload: { trackIndex: 0, laneId: 1, param: 'fx:1:wet' } },
      { type: 'REORDER_TRACK_EFFECTS', payload: { trackIndex: 0, fromIndex: 0, toIndex: 1 } });
    expect(s.tracks[0].effects!.map((e) => [e.name, e.instanceId])).toEqual([['Limiter', 2], ['Reverb', 1]]);
    expect(s.tracks[0].automationLanes).toEqual([{ id: 1, param: 'fx:1:wet' }]);
  });

  it('tracks loaded from a save get instance ids for effects that have none', () => {
    const s = run(seed(), { type: 'SET_TRACKS', payload: [{ id: 1, name: 'A', clips: [], effects: [reverb, reverb] } as unknown as Track] });
    expect(s.tracks[0].effects!.map((e) => e.instanceId)).toEqual([1, 2]);
  });
});

// 2026-12-15, "We also want to be able to change the lane's line color"
describe('a lane\'s line colour', () => {
  const colour = (color?: 'red' | 'teal'): TracksAction => ({ type: 'SET_AUTOMATION_LANE_COLOR', payload: { trackIndex: 0, laneId: 1, color } });

  it('is the lane\'s own: one of the track palette\'s colours, or none for the default', () => {
    const s = run(seed(), add(), add(), colour('red'));
    expect(s.tracks[0].automationLanes).toEqual([{ id: 1, param: 'volume', color: 'red' }, { id: 2, param: 'volume' }]);
    expect(run(s, colour()).tracks[0].automationLanes![0]).toEqual({ id: 1, param: 'volume' });
  });

  it('is an edit, as a track\'s colour is: undo takes it back', () => {
    const s = run(seed(), add(), colour('teal'));
    expect(hasUnsavedChanges(s)).toBe(true);
    expect(run(s, { type: 'UNDO' }).tracks[0].automationLanes![0].color).toBeUndefined();
  });

  it('the same colour again changes nothing', () => {
    const s = run(seed(), add(), colour('red'));
    expect(run(s, colour('red')).tracks).toBe(s.tracks);
  });

  it('is kept by a save; a colour that is not in the palette is dropped', () => {
    const s = run(seed(), { type: 'SET_TRACKS', payload: [{
      id: 1, name: 'A', clips: [],
      automationLanes: [{ id: 1, param: 'volume', color: 'violet' }, { id: 2, param: 'pan', color: 'chartreuse' }],
    } as unknown as Track] });
    expect(s.tracks[0].automationLanes).toEqual([{ id: 1, param: 'volume', color: 'violet' }, { id: 2, param: 'pan' }]);
  });
});

// 2026-12-15, "how can I collapse the lanes to save height? Should I be
// able to resize each one?"
describe('folding a track\'s lanes away', () => {
  const fold = (collapsed: boolean): TracksAction => ({ type: 'SET_AUTOMATION_LANES_COLLAPSED', payload: { trackIndex: 0, collapsed } });

  it('folds every lane of the track away; the lanes and their curves stay', () => {
    const s = run(seed(), add(), add('pan'), points([{ time: 1, db: -6 }]), fold(true));
    expect(s.tracks[0].automationLanesCollapsed).toBe(true);
    expect(s.tracks[0].automationLanes).toHaveLength(2);
    expect(s.tracks[0].automation).toEqual({ volume: [{ time: 1, db: -6 }] });
  });

  it('unfolding shows EVERY lane, the ones hidden one by one too', () => {
    const s = run(seed(), add(), add('pan'),
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 2, hidden: true } },
      fold(true), fold(false));
    expect(s.tracks[0].automationLanesCollapsed).toBeUndefined();
    expect(s.tracks[0].automationLanes!.map((l) => l.hidden)).toEqual([undefined, undefined]);
  });

  it('is the view: not an undo step, not an unsaved change, and an undo keeps it', () => {
    const s0 = run(seed(), add());
    const s = run({ ...s0, savedRevision: s0.revision }, fold(true));
    expect(hasUnsavedChanges(s)).toBe(false);
    expect(s.past.length).toBe(s0.past.length);
    const edited = run(s, points([{ time: 1, db: -6 }]));
    expect(run(edited, { type: 'UNDO' }).tracks[0].automationLanesCollapsed).toBe(true);
  });

  it('adding a lane, or showing one, unfolds: what was asked for is seen', () => {
    const added = run(seed(), add(), fold(true), add('pan'));
    expect(added.tracks[0].automationLanesCollapsed).toBeUndefined();
    expect(added.tracks[0].automationLanes).toHaveLength(2);
    // Showing ONE lane unfolds and leaves the other hidden lanes hidden
    const shown = run(seed(), add(), add('pan'),
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 2, hidden: true } },
      fold(true),
      { type: 'SET_AUTOMATION_LANE_HIDDEN', payload: { trackIndex: 0, laneId: 1, hidden: false } });
    expect(shown.tracks[0].automationLanesCollapsed).toBeUndefined();
    expect(shown.tracks[0].automationLanes!.map((l) => !!l.hidden)).toEqual([false, true]);
  });

  it('a track with no lanes has nothing to fold', () => {
    const s = seed();
    expect(run(s, fold(true))).toBe(s);
  });

  it('a save keeps the fold', () => {
    const s = run(seed(), { type: 'SET_TRACKS', payload: [{ id: 1, name: 'A', clips: [], automationLanes: [{ id: 1, param: 'volume' }], automationLanesCollapsed: true } as unknown as Track] });
    expect(s.tracks[0].automationLanesCollapsed).toBe(true);
  });
});

// 2026-12-15, "I should be able to reorder the automation lanes"
describe('reordering a track\'s lanes', () => {
  const move = (laneId: number, beforeLaneId: number | null): TracksAction => ({ type: 'MOVE_AUTOMATION_LANE', payload: { trackIndex: 0, laneId, beforeLaneId } });
  const three = () => run(seed(), add(), add('pan'), addEmpty);
  const order = (s: TracksState) => lanes(s).map((l) => l.id);

  it('moves a lane to just before another, or to the end; the lanes themselves and the curves are untouched', () => {
    const s0 = run(three(), points([{ time: 1, db: -6 }]));
    expect(order(s0)).toEqual([1, 2, 3]);
    const up = run(s0, move(3, 1));
    expect(order(up)).toEqual([3, 1, 2]);
    expect(lanes(up).find((l) => l.id === 1)).toBe(lanes(s0).find((l) => l.id === 1));
    expect(curve(up)).toEqual([{ time: 1, db: -6 }]);
    expect(order(run(s0, move(1, null)))).toEqual([2, 3, 1]);
    expect(order(run(s0, move(1, 3)))).toEqual([2, 1, 3]);
  });

  it('a move that changes nothing returns the state as it was', () => {
    const s0 = three();
    expect(run(s0, move(1, 2))).toBe(s0);      // already just before lane 2
    expect(run(s0, move(3, null))).toBe(s0);   // already last
    expect(run(s0, move(2, 2))).toBe(s0);      // before itself
    expect(run(s0, move(9, 1))).toBe(s0);      // no such lane
    expect(run(s0, move(1, 9))).toBe(s0);      // no such target
  });

  it('is an edit: one undo step puts the order back, and a drag\'s many moves are one step inside an undo gesture', () => {
    const s0 = three();
    const moved = run(s0, move(3, 1));
    expect(hasUnsavedChanges({ ...moved, savedRevision: s0.revision })).toBe(true);
    expect(order(run(moved, { type: 'UNDO' }))).toEqual([1, 2, 3]);
    const dragged = run(s0, { type: 'BEGIN_UNDO_GESTURE' }, move(3, 2), move(3, 1), { type: 'END_UNDO_GESTURE' });
    expect(order(dragged)).toEqual([3, 1, 2]);
    expect(dragged.past.length).toBe(s0.past.length + 1);
    expect(order(run(dragged, { type: 'UNDO' }))).toEqual([1, 2, 3]);
  });
});

