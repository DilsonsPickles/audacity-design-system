/**
 * AUDIO IN NO PROJECT FILE YET IS KEPT IN THE RECOVERY FOLDER (2026-12-09,
 * "Now do the recovery folder for unsaved audio"; the desktop app). A
 * project's draft holds its tracks but never its audio, so a recording made
 * since the last save — or in a project never saved to a file — was gone
 * after a reload or a crash. Each such clip's audio is now written to the
 * shell's recovery folder (projectRecovery.cjs) once, soon after it is made,
 * and read back when the project opens. A save to the project's file clears
 * the folder: the audio is in the file then.
 *
 * This is the page's bookkeeping: which clips' audio is SAFE (it came from
 * the project's file, from the recovery folder, or has been written there)
 * and which has still to be written.
 */
const safe = new Map<string, Set<string>>();

interface ClipLike { id?: unknown; sourceClipId?: unknown }
interface TrackLike { clips?: unknown }

/** The ids of the audio a project needs: each clip's own, and the clip a
 *  copy plays from (`sourceClipId`) — the engine holds audio under either */
export function audioClipIds(tracks: readonly unknown[]): string[] { // justified: the host's tracks — read for two id fields only
  const ids = new Set<string>();
  for (const track of tracks as readonly TrackLike[]) {
    if (!Array.isArray(track?.clips)) continue;
    for (const clip of track.clips as ClipLike[]) {
      if (clip?.id !== undefined && clip.id !== null) ids.add(String(clip.id));
      if (clip?.sourceClipId !== undefined && clip.sourceClipId !== null) ids.add(String(clip.sourceClipId));
    }
  }
  return [...ids];
}

/** This audio is in the project's file or its recovery folder */
export function markClipAudioSafe(projectId: string, clipIds: Iterable<string>): void {
  let set = safe.get(projectId);
  if (!set) safe.set(projectId, (set = new Set()));
  for (const id of clipIds) set.add(String(id));
}

/** Nothing is known of this project's audio (it closed, or was removed) */
export function forgetProjectAudio(projectId: string): void {
  safe.delete(projectId);
}

/** The clips whose audio is held (`heldIds`) and is not yet safe */
export function clipsNeedingRecovery(projectId: string, tracks: readonly unknown[], heldIds: Iterable<string>): string[] { // justified: the host's tracks — see audioClipIds
  const held = new Set(Array.from(heldIds, String));
  const known = safe.get(projectId);
  return audioClipIds(tracks).filter((id) => held.has(id) && !known?.has(id));
}

export interface ClipAudioSource {
  /** The ids of the clips whose audio the engine holds */
  ids: () => string[];
  /** One clip's audio as a WAV; null when it cannot be had */
  wav: (clipId: string) => ArrayBuffer | null;
}

/** Writes the audio of every clip that needs it; how many were written. A
 *  write that fails is left to the next call. */
export async function recoverNewClipAudio(
  write: (projectId: string, clipId: string, bytes: Uint8Array) => Promise<void>,
  projectId: string,
  tracks: readonly unknown[], // justified: the host's tracks — see audioClipIds
  source: ClipAudioSource,
): Promise<number> {
  let written = 0;
  for (const clipId of clipsNeedingRecovery(projectId, tracks, source.ids())) {
    const wav = source.wav(clipId);
    if (!wav) continue;
    try {
      await write(projectId, clipId, new Uint8Array(wav));
      markClipAudioSafe(projectId, [clipId]);
      written += 1;
    } catch (error) {
      console.error('Recovery audio not written:', error);
    }
  }
  return written;
}
