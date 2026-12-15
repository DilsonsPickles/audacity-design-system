/**
 * AUTOMATION LANES (2026-12-15): a track's pan. The engine had no pan until
 * then — the header's knob never reached the audio. Each track now has a
 * panner after its gains; its value is the knob's (`base`, −100…100), or the
 * Pan lane's curve where the lane has points (linear between points, the
 * ends held, −100 hard left … 100 hard right, kept in a point's `db` field
 * as the envelope parts keep every value).
 */
import type { MasterPoint } from './masterAutomation';

/** The Pan lane's value at song time t; undefined with no points */
export function panAt(points: MasterPoint[], t: number): number | undefined {
  if (points.length === 0) return undefined;
  const pts = [...points].sort((a, b) => a.time - b.time);
  if (t <= pts[0].time) return pts[0].db;
  const last = pts[pts.length - 1];
  if (t >= last.time) return last.db;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    if (t >= a.time && t <= b.time) {
      return b.time === a.time ? b.db : a.db + ((t - a.time) / (b.time - a.time)) * (b.db - a.db);
    }
  }
  return last.db;
}

/** What schedulePan needs of a pan parameter (Tone's Panner.pan, an AudioParam) */
export interface PanParam {
  cancelAndHoldAtTime(time: number): unknown;
  setValueAtTime(value: number, time: number): unknown;
  linearRampToValueAtTime(value: number, time: number): unknown;
}

export interface PanSchedule {
  points: MasterPoint[];
  /** The knob's pan, −100…100: the value with no lane points */
  base: number;
  from: number;
  to: number;
  /** Context time of `from` */
  at: number;
  speed: number;
  playing: boolean;
}

/** The panner from `from`, as scheduleMasterGain schedules the gains */
export function schedulePan(param: PanParam, s: PanSchedule): void {
  const toPan = (v: number) => Math.max(-1, Math.min(1, v / 100));
  param.cancelAndHoldAtTime(s.at);
  param.setValueAtTime(toPan(panAt(s.points, s.from) ?? s.base), s.at);
  if (!s.playing || s.points.length === 0 || !(s.to > s.from)) return;
  const inside = s.points.filter((p) => p.time > s.from && p.time < s.to).sort((a, b) => a.time - b.time);
  for (const p of [...inside, { time: s.to, db: panAt(s.points, s.to)! }]) {
    param.linearRampToValueAtTime(toPan(p.db), s.at + (p.time - s.from) / s.speed);
  }
}
