/**
 * The master row as a project saves it: the master volume automation
 * (points in absolute project seconds), whether the row is shown, and its
 * height. JSON writes a −∞ point's dB as null — read back here as −∞.
 */

export interface MasterEnvelopePoint {
  time: number;
  db: number;
}

export interface MasterTrackData {
  envelope: MasterEnvelopePoint[];
  show: boolean;
  height: number;
}

// 64 (2026-12-15, "make the master track shorter"): two rows, the name and
// the controls; it was a track's 114
export const MASTER_TRACK_DEFAULT_HEIGHT = 64;
/** The card's insets in its row: 12px above (the gutter's 12px to the left, matched — "make sure the
    space above the track header matches the space to the left") and 2px below */
export const MASTER_CARD_INSET_TOP = 12;
export const MASTER_CARD_INSET_BOTTOM = 2;
/** A collapsed track's 44px card and the insets */
export const MASTER_TRACK_MIN_HEIGHT = 44 + MASTER_CARD_INSET_TOP + MASTER_CARD_INSET_BOTTOM;
export const MASTER_TRACK_MAX_HEIGHT = 400;

export const DEFAULT_MASTER_TRACK: MasterTrackData = {
  envelope: [],
  show: false,
  height: MASTER_TRACK_DEFAULT_HEIGHT,
};

export const clampMasterTrackHeight = (height: number): number =>
  Math.min(MASTER_TRACK_MAX_HEIGHT, Math.max(MASTER_TRACK_MIN_HEIGHT, Math.round(height)));

function readPoint(raw: unknown): MasterEnvelopePoint | null {
  if (typeof raw !== 'object' || raw === null) return null;
  const { time, db } = raw as { time?: unknown; db?: unknown };
  if (typeof time !== 'number' || !Number.isFinite(time)) return null;
  if (db === null || db === -Infinity) return { time, db: -Infinity };
  if (typeof db !== 'number' || !Number.isFinite(db)) return null;
  return { time, db };
}

/** A saved master row, checked field by field; anything malformed is the default's. */
export function readMasterTrack(raw: unknown): MasterTrackData {
  if (typeof raw !== 'object' || raw === null) return DEFAULT_MASTER_TRACK;
  const { envelope, show, height } = raw as { envelope?: unknown; show?: unknown; height?: unknown };
  const points = Array.isArray(envelope)
    ? envelope.map(readPoint).filter((p): p is MasterEnvelopePoint => p !== null).sort((a, b) => a.time - b.time)
    : DEFAULT_MASTER_TRACK.envelope;
  return {
    envelope: points,
    show: typeof show === 'boolean' ? show : DEFAULT_MASTER_TRACK.show,
    height: typeof height === 'number' && Number.isFinite(height)
      ? clampMasterTrackHeight(height)
      : DEFAULT_MASTER_TRACK.height,
  };
}

/** The master row to save, from the tracks state. */
export function masterTrackOf(state: {
  masterEnvelope: MasterEnvelopePoint[];
  showMasterTrack: boolean;
  masterTrackHeight: number;
}): MasterTrackData {
  return { envelope: state.masterEnvelope, show: state.showMasterTrack, height: state.masterTrackHeight };
}
