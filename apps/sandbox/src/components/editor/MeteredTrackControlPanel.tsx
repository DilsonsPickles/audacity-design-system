import { TrackControlPanel, type TrackControlPanelProps } from '@audacity-ui/components';
import { useRecordingClipped, useRecordingMeters } from '../../utils/recordingMeterStore';

export interface MeteredTrackControlPanelProps extends TrackControlPanelProps {
  /** This row shows the MICROPHONE's meter (the recording track, or the
   *  focused track while the mic is monitored): its level and recent peak
   *  come from the meter store, reading by reading. Any other row keeps the
   *  meter props it is handed (the playback meter) and never re-renders for
   *  a mic reading. */
  micMeter?: boolean;
}

/**
 * A track header that reads the mic's meter ITSELF (2026-12-09): the level is
 * read 60 times a second, and passing it down from the tracks state meant the
 * whole editor re-rendered for each reading. TrackControlSidePanel clones its
 * children with extra props, which pass straight through here.
 *
 * The clip lamp is every row's, lit once the mic has clipped since the last
 * recording started or stopped — what `recordingPeakLevel > 100` was.
 */
export function MeteredTrackControlPanel({ micMeter = false, ...props }: MeteredTrackControlPanelProps) {
  const mic = useRecordingMeters(micMeter);
  const clipped = useRecordingClipped();
  return (
    <TrackControlPanel
      {...props}
      {...(micMeter && {
        meterLevel: mic.level,
        meterLevelLeft: mic.level,
        meterLevelRight: mic.level,
        meterRecentPeak: mic.recentPeak,
      })}
      meterClipped={clipped}
    />
  );
}
