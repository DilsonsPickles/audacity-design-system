/**
 * The master volume automation: one line of points over the whole
 * project, in ABSOLUTE PROJECT SECONDS. Linear in dB between points; the
 * first value held before the first point, the last after the last; no
 * points = 0 dB. A −∞ point is silence: a dB line to −∞ is undefined, so
 * a segment with a −∞ end is interpolated in linear gain toward 0.
 *
 * Shared by playback (planMasterRamps → the master gain's schedule) and
 * mixdown (applyMasterAutomation on the rendered channels), so the two
 * hear one curve.
 */

export interface MasterPoint {
  time: number;
  db: number;
}

export interface MasterRamp {
  /** Song time, seconds. */
  time: number;
  /** Linear gain. */
  gain: number;
}

const dbToGain = (db: number): number => (db === -Infinity ? 0 : 10 ** (db / 20));

function sorted(points: MasterPoint[]): MasterPoint[] {
  for (let i = 1; i < points.length; i++) {
    if (points[i].time < points[i - 1].time) return [...points].sort((a, b) => a.time - b.time);
  }
  return points;
}

function gainBetween(a: MasterPoint, b: MasterPoint, time: number): number {
  const span = b.time - a.time;
  const f = span <= 0 ? 1 : (time - a.time) / span;
  if (a.db === -Infinity || b.db === -Infinity) {
    const ga = dbToGain(a.db);
    const gb = dbToGain(b.db);
    return ga + (gb - ga) * f;
  }
  return dbToGain(a.db + (b.db - a.db) * f);
}

function gainIn(points: MasterPoint[], time: number): number {
  if (points.length === 0) return 1;
  if (time <= points[0].time) return dbToGain(points[0].db);
  const last = points[points.length - 1];
  if (time >= last.time) return dbToGain(last.db);
  // The segment holding `time` (binary search — playback asks per ramp,
  // mixdown per sample).
  let lo = 0;
  let hi = points.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (points[mid].time <= time) lo = mid;
    else hi = mid;
  }
  return gainBetween(points[lo], points[hi], time);
}

/** The curve's linear gain at a project time. */
export function masterGainAt(points: MasterPoint[], time: number): number {
  return gainIn(sorted(points), time);
}

/**
 * The breakpoints of [from, to]: the curve's value at `from`, every point
 * strictly inside, and its value at `to`. Playback ramps between them; a
 * loop passes its end as `to`.
 */
export function planMasterRamps(points: MasterPoint[], from: number, to: number): MasterRamp[] {
  const pts = sorted(points);
  const ramps: MasterRamp[] = [{ time: from, gain: gainIn(pts, from) }];
  for (const p of pts) {
    if (p.time > from && p.time < to) ramps.push({ time: p.time, gain: dbToGain(p.db) });
  }
  if (to > from) ramps.push({ time: to, gain: gainIn(pts, to) });
  return ramps;
}

/** Multiplies rendered channels by the curve, in place; sample i is at
 *  startTime + i / sampleRate (0 for the mix; a clip's place for a track lane). */
export function applyMasterAutomation(
  channels: Float32Array[],
  sampleRate: number,
  points: MasterPoint[],
  startTime = 0,
): void {
  if (points.length === 0) return;
  const pts = sorted(points);
  const length = channels.reduce((n, ch) => Math.max(n, ch.length), 0);
  for (let i = 0; i < length; i++) {
    const g = gainIn(pts, startTime + i / sampleRate);
    if (g === 1) continue;
    for (const ch of channels) {
      if (i < ch.length) ch[i] *= g;
    }
  }
}

/** What scheduleMasterGain needs of a gain parameter (a Tone Param or an AudioParam) */
export interface MasterGainParam {
  cancelAndHoldAtTime(time: number): unknown;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
  exponentialRampToValueAtTime(value: number, time: number): unknown;
}

export interface MasterGainSchedule {
  points: MasterPoint[];
  /** Song time the schedule starts from, and where it ends (a loop's end, or the last point) */
  from: number;
  to: number;
  /** Context time of `from` */
  at: number;
  /** Playback speed: song seconds per context second */
  speed: number;
  /** The master volume, 0..1 */
  volume: number;
  /** Stopped: the value at `from` alone */
  playing: boolean;
}

/**
 * Schedules the master gain from `from` at context time `at`. It HOLDS
 * whatever ramp is in progress at `at` (cancelAndHoldAtTime) rather than
 * cancelling it — a cancelled ramp drops the param back to the event before
 * it, which a replan mid-fade, or a loop wrap a tick before the last ramp
 * ends, heard as a jump to a stale gain. Exponential ramps between audible
 * gains are the curve's dB line; a ramp to or from silence is linear in
 * gain, as the curve is there; a flat stretch is held by an event at its end,
 * so the ramp after it starts at its own first point.
 */
export function scheduleMasterGain(param: MasterGainParam, s: MasterGainSchedule): void {
  param.cancelAndHoldAtTime(s.at);
  param.setValueAtTime(s.volume * masterGainAt(s.points, s.from), s.at);
  // Silent throughout at volume 0 (muted): nothing to ramp, and an
  // exponential ramp from 0 is NaN to Tone's next hold
  if (!s.playing || s.volume <= 0 || s.points.length === 0 || !(s.to > s.from)) return;
  const ramps = planMasterRamps(s.points, s.from, s.to);
  for (let i = 1; i < ramps.length; i++) {
    const when = s.at + (ramps[i].time - s.from) / s.speed;
    const value = s.volume * ramps[i].gain;
    // A flat stretch is a held value: an event at its end, so the next
    // ramp starts there and not at the event before it (the press of Play)
    if (ramps[i].gain === ramps[i - 1].gain) {
      if (ramps.slice(i + 1).some((r) => r.gain !== ramps[i].gain)) param.setValueAtTime(value, when);
      continue;
    }
    if (ramps[i - 1].gain > 0 && ramps[i].gain > 0) param.exponentialRampToValueAtTime(value, when);
    else param.linearRampToValueAtTime(value, when);
  }
}

/** AUTOMATION LANES (2026-12-15): a track's Volume lane points, from the
 *  host's track (`automationLanes`, one lane per parameter); none = [] */
export function volumeLanePoints(track: { automationLanes?: ReadonlyArray<{ param: string; points: MasterPoint[] }> }): MasterPoint[] {
  return track.automationLanes?.find((l) => l.param === 'volume')?.points ?? [];
}
