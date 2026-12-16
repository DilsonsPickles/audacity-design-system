import React from 'react';
import { ClipBody, computeFadeCurves, localFadeRegionsByClip } from '@audacity-ui/components';
import type { Clip, Track } from '../../contexts/TracksContext';

/** How faint a ghost is: enough to read the audio's shape, never enough to
 *  compete with the automation line drawn over it */
export const LANE_GHOST_OPACITY = 0.3;

/** A reversed clip's arrays, mirrored ONCE per array (the body draws a
 *  reversed clip mirrored; a copy per render would be a copy per frame of
 *  a drag) */
const mirrored = new WeakMap<number[], number[]>();
const mirror = (data: number[] | undefined): number[] | undefined => {
  if (!data) return undefined;
  let out = mirrored.get(data);
  if (!out) {
    out = [...data].reverse();
    mirrored.set(data, out);
  }
  return out;
};

/** The waveform arrays a clip's ghost draws: its own, mirrored when the
 *  clip is reversed — what its body shows */
export function laneGhostWaveforms(clip: Clip): { mono?: number[]; left?: number[]; right?: number[] } {
  const pick = clip.reversed ? mirror : (data: number[] | undefined) => data;
  return { mono: pick(clip.waveform), left: pick(clip.waveformLeft), right: pick(clip.waveformRight) };
}

/**
 * GHOST CLIPS (2026-12-16, "can we try adding a ghost clip on each lane so
 * that the User has a reference to the audio?"): behind an automation
 * lane's line, each of the track's clips drawn again where it is in time —
 * THE CLIP'S OWN BODY (the design system's `ClipBody`: its waveform, in its
 * colour, a stereo clip's two channels, shaped by its fades and its clip
 * envelope as the body above is), as tall as the lane's body, faint.
 * A picture: it takes no pointer (the lane's line is what is edited there)
 * and no screen reader. A clip that carries no waveform is a plain block
 * its length. Drawn only while the preference is on — the host decides.
 */
export const LaneClipGhosts: React.FC<{
  clips: readonly Clip[];
  /** The track's colour; a clip's own colour wins */
  trackColor: Track['color'];
  /** The classic clip style: every clip, and so every ghost, is classic */
  classic?: boolean;
  pixelsPerSecond: number;
  /** The lane's body height */
  height: number;
}> = React.memo(({ clips, trackColor, classic = false, pixelsPerSecond, height }) => {
  // THE GHOST MATCHES ITS CLIP (2026-12-16): the body above draws its
  // waveform as it will sound — shrunk by its quick fades, its crossfades
  // and its clip envelope — and the ghost is handed the same regions, by
  // the track's own two functions, so the two never disagree
  const fadeRegions = React.useMemo(() => localFadeRegionsByClip(clips, computeFadeCurves(clips)), [clips]);
  return (
  <>
    {clips.map((clip) => {
      const width = clip.duration * pixelsPerSecond;
      if (!(width > 0) || !(height > 0)) return null;
      const { mono, left, right } = laneGhostWaveforms(clip);
      const stereo = Boolean(left && right);
      const trimStart = clip.trimStart || 0;
      return (
        <div
          key={clip.id}
          data-lane-clip-ghost={clip.id}
          aria-hidden="true"
          style={{
            position: 'absolute',
            left: clip.start * pixelsPerSecond,
            top: 0,
            width,
            height,
            opacity: LANE_GHOST_OPACITY,
            pointerEvents: 'none',
            overflow: 'hidden',
            borderRadius: 2,
          }}
        >
          <ClipBody
            color={classic ? 'classic' : (clip.ownColor ?? trackColor ?? 'blue')}
            variant="waveform"
            channelMode={stereo ? 'stereo' : 'mono'}
            width={width}
            height={height}
            waveformData={stereo ? undefined : mono}
            waveformLeft={stereo ? left : undefined}
            waveformRight={stereo ? right : undefined}
            clipStartTime={clip.start}
            clipDuration={clip.duration}
            clipTrimStart={trimStart}
            clipFullDuration={clip.fullDuration || trimStart + clip.duration}
            clipStretchFactor={clip.stretchFactor || 1}
            pixelsPerSecond={pixelsPerSecond}
            fadeRegions={fadeRegions.get(clip.id)}
            // The envelope scales the waveform; its line is the clip's own
            envelope={clip.envelopePoints}
            showEnvelope={false}
          />
        </div>
      );
    })}
  </>
  );
});
LaneClipGhosts.displayName = 'LaneClipGhosts';
