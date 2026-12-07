/**
 * Which selected neighbours a selected track JOINS (2026-12-07, "it's not
 * looking great with multiple tracks selected").
 *
 * A selected track is outlined: one frame round its whole row. Each track
 * drawing its own frame put two lines side by side wherever two selected
 * tracks met, so a RUN of selected tracks wears ONE frame — a track leaves
 * open the side on which it joins another selected track.
 *
 * Two rows join when both are selected, both are tracks (a group header is
 * never outlined), both are on screen, they are neighbours among the rows
 * on screen, and no group floor lies between them.
 */
export interface SelectionJoin {
  /** The visible row above is a selected track this one runs on from */
  above: boolean;
  /** The visible row below is a selected track this one runs on into */
  below: boolean;
}

interface JoinTrackLike { type?: string }
interface JoinRowLayout { hidden: boolean; closing: number }

export function selectionJoins(
  tracks: readonly JoinTrackLike[],
  selectedTrackIndices: readonly number[],
  layout: ReadonlyArray<JoinRowLayout | undefined>,
): SelectionJoin[] {
  const joins: SelectionJoin[] = tracks.map(() => ({ above: false, below: false }));
  const selected = new Set(selectedTrackIndices);
  const outlined = (i: number) =>
    selected.has(i) && tracks[i]?.type !== 'folder' && layout[i]?.hidden !== true;

  let previous = -1; // the last row on screen
  tracks.forEach((_track, i) => {
    if (layout[i]?.hidden === true) return;
    if (previous >= 0 && outlined(previous) && outlined(i) && (layout[previous]?.closing ?? 0) === 0) {
      joins[previous].below = true;
      joins[i].above = true;
    }
    previous = i;
  });
  return joins;
}
