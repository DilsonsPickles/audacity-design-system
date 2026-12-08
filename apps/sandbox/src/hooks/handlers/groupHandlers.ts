import { announce, toast } from '@audacity-ui/components';
import type { TracksState, TracksAction, Track } from '../../contexts/TracksContext';

export interface GroupHandlerDeps {
  state: TracksState;
  dispatch: React.Dispatch<TracksAction>;
}

const selectedClipsOf = (tracks: Track[]) => tracks.flatMap((t) => t.clips.filter((c) => c.selected));
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The groups the selected clips are in */
export function selectedGroupIds(tracks: Track[]): string[] {
  const ids = new Set<string>();
  for (const c of selectedClipsOf(tracks)) if (c.groupId !== undefined) ids.add(c.groupId);
  return Array.from(ids);
}

/** Two or more clips selected that are not exactly one whole group already */
export function selectionCanGroup(tracks: Track[]): boolean {
  const clips = selectedClipsOf(tracks);
  if (clips.length < 2) return false;
  const first = clips[0].groupId;
  if (first === undefined || clips.some((c) => c.groupId !== first)) return true;
  return tracks.some((t) => t.clips.some((c) => c.groupId === first && !c.selected));
}

/** Cmd/Ctrl+G, Edit › Group clips: the selected clips become one group. */
export function handleGroupClips({ state, dispatch }: GroupHandlerDeps): void {
  if (!selectionCanGroup(state.tracks)) {
    announce(selectedClipsOf(state.tracks).length < 2 ? 'Select two or more clips to group them.' : 'These clips are already a group.');
    return;
  }
  dispatch({ type: 'GROUP_SELECTED_CLIPS' });
  const clips = selectedClipsOf(state.tracks).length;
  const tracks = state.tracks.filter((t) => t.clips.some((c) => c.selected)).length;
  // The toast is a polite live region: it is the announcement.
  toast.success('Clips grouped', `${plural(clips, 'clip')} on ${plural(tracks, 'track')}`);
}

/** Cmd/Ctrl+Shift+G, Edit › Ungroup clips: every group in the selection. */
export function handleUngroupClips({ state, dispatch }: GroupHandlerDeps): void {
  const ids = selectedGroupIds(state.tracks);
  if (ids.length === 0) {
    announce('No grouped clips are selected.');
    return;
  }
  const clips = state.tracks.reduce((n, t) => n + t.clips.filter((c) => c.groupId !== undefined && ids.includes(c.groupId)).length, 0);
  for (const groupId of ids) dispatch({ type: 'UNGROUP_CLIPS', payload: { groupId } });
  toast.success('Clips ungrouped', ids.length > 1 ? `${plural(ids.length, 'group')}, ${plural(clips, 'clip')}` : plural(clips, 'clip'));
}
