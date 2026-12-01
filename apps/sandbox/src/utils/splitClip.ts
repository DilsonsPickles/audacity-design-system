import type { Clip, Track } from '../contexts/TracksContext';

/** A fade shorter than this is no fade (the reducers' MIN_FADE_SECONDS) */
const MIN_FADE_SECONDS = 0.02;

/** A cut this close to a clip's edge is at the edge: there is nothing to cut off. */
const EDGE_EPSILON = 0.0001;

/** Cut one clip in two: the left piece keeps the id, the right one takes
 *  `rightId`. Every split goes through here (the reducer's, the range's). */
export function splitClipAt(clip: Clip, leftEnd: number, rightStart: number, rightId: number): [Clip, Clip] {
  const originalTrimStart = clip.trimStart ?? 0;
  const originalEnd = clip.start + clip.duration;
  const fullDuration = clip.fullDuration ?? (originalTrimStart + clip.duration);

  // A cut edge has NO fade: the left half keeps only the original's
  // fade-in, the right half only its fade-out (shapes go with them).
  // Spreading the whole clip into both put the fade-out on the left
  // half's cut edge and the fade-in on the right's — every split
  // grew two fades that nobody asked for.
  //
  // A FADE BELONGS TO ITS EDGE, SHORTENED TO FIT (2026-10-27, "go
  // with the edge-owned fade, shortened to fit" — after a day with
  // fade PIECES, slices of the curve that kept the sound exact but
  // drew curves no gesture could make: "that's making impossible
  // fade curves"). A cut inside a fade leaves the half that holds
  // the fade's edge a WHOLE fade, silence to full, squeezed into the
  // half's length; the other half has none. The volume never jumps
  // at the cut — the left half reaches full at its end and the right
  // half starts there — but the fade gets quicker. The SHORTENED
  // length is what is stored: keeping the original behind the scenes
  // let the fade regrow when the half's edge was dragged back out.
  const leftLength = leftEnd - clip.start;
  const rightLength = originalEnd - rightStart;
  const fitted = (len: number | undefined, room: number) => {
    if (len === undefined) return undefined;
    const n = Math.min(len, room);
    return n >= MIN_FADE_SECONDS ? n : undefined;
  };
  const { fadeOut: _lo, fadeOutShape: _los, crossfadeOutShape: _lxs, ...leftBase } = clip;
  const { fadeIn: _ri, fadeInShape: _ris, crossfadeInShape: _rxs, ...rightBase } = clip;
  const leftFadeIn = fitted(clip.fadeIn, leftLength);
  const rightFadeOut = fitted(clip.fadeOut, rightLength);

  // Left segment keeps the original id and waveform reference.
  const leftSegment: Clip = {
    ...leftBase,
    fadeIn: leftFadeIn,
    ...(leftFadeIn === undefined ? { fadeInShape: undefined } : {}),
    duration: leftLength,
    fullDuration,
  };

  // Right segment gets a fresh id; trimStart advances by skipped audio length.
  // `sourceClipId` is carried forward (or set to the original id on
  // first split) so the audio engine can find the shared buffer.
  const rightSegment: Clip = {
    ...rightBase,
    fadeOut: rightFadeOut,
    ...(rightFadeOut === undefined ? { fadeOutShape: undefined } : {}),
    id: rightId,
    start: rightStart,
    duration: originalEnd - rightStart,
    trimStart: originalTrimStart + (rightStart - clip.start),
    fullDuration,
    sourceClipId: clip.sourceClipId ?? clip.id,
  };

  return [leftSegment, rightSegment];
}

/**
 * Split every clip of the given tracks at BOTH edges of a time range, and
 * name the pieces that sit within it (2026-12-01) — a clip already wholly
 * inside the range counts as one, uncut. `cuts` is how many cuts were made;
 * with none, `tracks` is the input.
 */
export function splitTracksAtRange(
  tracks: Track[],
  startTime: number,
  endTime: number,
  trackIndices: number[],
): { tracks: Track[]; inside: { trackIndex: number; clipId: number }[]; cuts: number } {
  let nextId = 1;
  for (const t of tracks) {
    for (const c of t.clips) if (c.id >= nextId) nextId = c.id + 1;
  }
  const inside: { trackIndex: number; clipId: number }[] = [];
  let cuts = 0;
  const next = tracks.map((track, trackIndex) => {
    if (!trackIndices.includes(trackIndex)) return track;
    const clips = track.clips.flatMap((clip) => {
      const end = clip.start + clip.duration;
      if (end <= startTime + EDGE_EPSILON || clip.start >= endTime - EDGE_EPSILON) return [clip];
      const before: Clip[] = [];
      const after: Clip[] = [];
      let middle = clip;
      if (startTime > clip.start + EDGE_EPSILON) {
        const [left, right] = splitClipAt(middle, startTime, startTime, nextId++);
        before.push(left);
        middle = right;
        cuts++;
      }
      if (endTime < end - EDGE_EPSILON) {
        const [left, right] = splitClipAt(middle, endTime, endTime, nextId++);
        middle = left;
        after.push(right);
        cuts++;
      }
      inside.push({ trackIndex, clipId: middle.id });
      return [...before, middle, ...after];
    });
    return { ...track, clips };
  });
  return cuts === 0 ? { tracks, inside, cuts } : { tracks: next, inside, cuts };
}
