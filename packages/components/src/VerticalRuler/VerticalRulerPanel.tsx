import React, { useRef } from 'react';
import { VerticalRuler } from './VerticalRuler';
import { DbRuler } from './DbRuler';
import { EnvelopeDbRuler } from './EnvelopeDbRuler';
import { FrequencyRuler } from './FrequencyRuler';
import type { SpectrogramScale } from './FrequencyRuler';
import type { WaveformRulerFormat } from '../RulerFlyout';
import { getScaleMinFreq } from '../utils/spectrogramScales';
import { useTheme } from '../ThemeProvider';
import { useAccessibilityProfile } from '../contexts/AccessibilityProfileContext';
import { useCollapseTransition } from '../hooks/useCollapseTransition';
import { GROUP_COLLAPSE_MS, GROUP_COLLAPSE_EASING, AUTOMATION_LANE_SEAM } from '@audacity-ui/core';
import './VerticalRulerPanel.css';


/** A colour composited over an opaque base, as the canvas paints a
 *  track overlay over its floor: `rgba(...)` or `#rrggbb[aa]` over
 *  `#rrggbb` / `rgb(...)`. Returns a hex colour; an unparseable input
 *  returns the overlay itself. */
export function compositeOver(overlay: string, base: string): string {
  const parse = (c: string): [number, number, number, number] | null => {
    const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(c.trim());
    if (hex) {
      const n = parseInt(hex[1], 16);
      return [(n >> 16) & 255, (n >> 8) & 255, n & 255, hex[2] ? parseInt(hex[2], 16) / 255 : 1];
    }
    const rgb = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/i.exec(c.trim());
    if (rgb) return [+rgb[1], +rgb[2], +rgb[3], rgb[4] === undefined ? 1 : +rgb[4]];
    return null;
  };
  const o = parse(overlay);
  const b = parse(base);
  if (!o || !b) return overlay;
  const mix = (i: number) => Math.round(o[i] * o[3] + b[i] * (1 - o[3]));
  return `#${[mix(0), mix(1), mix(2)].map((v) => v.toString(16).padStart(2, '0')).join('')}`;
}

export interface TrackRulerConfig {
  /** Track ID */
  id: string;
  /** Track height in pixels — the EFFECTIVE height (0 for a child of a
   *  collapsed group), which is what the column stacks by. */
  height: number;
  /** The row's own height, for a row that is mid-way through hiding or
   *  appearing: what it shrinks from / grows to. Defaults to `height`. */
  naturalHeight?: number;
  /** Extra space below this row — the group floor when it is the last
   *  visible member of a group (core's GROUP_END_PAD). The panel and
   *  canvas columns add the same, so the three stay aligned. */
  endPad?: number;
  /** Whether track is selected */
  selected?: boolean;
  /** Whether track has focus */
  focused?: boolean;
  /** Whether the track container in the canvas has keyboard focus */
  containerFocused?: boolean;
  /** Whether track is stereo (shows two rulers) */
  stereo?: boolean;
  /** Track type */
  type?: 'mono' | 'stereo';
  /** View mode - determines which ruler to show */
  viewMode?: 'waveform' | 'spectrogram' | 'split';
  /** Track type - label and midi tracks show no ruler */
  trackType?: 'audio' | 'label' | 'midi' | 'folder';
  /** Split ratio for split view (0-1, default 0.5) */
  channelSplitRatio?: number;
  /** Waveform ruler format for this track */
  waveformRulerFormat?: WaveformRulerFormat;
  /** AUTOMATION LANES (2026-12-15): the track's visible lanes, under it in
   *  its row. `height` includes them; the track's ruler keeps the rest and
   *  each lane gets its scale (`EnvelopeDbRuler`, dB unless `kind` says pan). */
  /** THE LANES' HEADING ROW (2026-12-16, a trial): the height of the
   *  blank cell kept level with it, above the lanes — there while the
   *  lanes are folded away too. `height` includes it. Absent / 0 = none. */
  lanesHeading?: number;
  lanes?: ReadonlyArray<{ /** The selected lane (2026-12-16): its cell is tinted */ selected?: boolean; height: number; /** 'none' = an empty lane: a blank cell; 'linear' = an effect parameter's `min`…`max`, the maximum at the top */ kind?: 'db' | 'pan' | 'none' | 'linear'; min?: number; max?: number }>;
  /** Spectrogram scale for this track */
  spectrogramScale?: SpectrogramScale;
  /** Minimum frequency in Hz for spectrogram ruler */
  minFreq?: number;
  /** Maximum frequency in Hz for spectrogram ruler */
  maxFreq?: number;
}

export interface VerticalRulerPanelProps {
  /**
   * Array of track configurations
   */
  tracks: TrackRulerConfig[];
  /**
   * Width of the panel
   * @default 32
   */
  width?: number;
  /**
   * Height of the header (ruler header)
   * @default 40
   */
  headerHeight?: number;
  /**
   * Gap between tracks
   * @default 2
   */
  trackGap?: number;
  /**
   * Vertical scroll offset in pixels
   * @default 0
   */
  scrollY?: number;
  /**
   * Mouse cursor Y position in pixels (relative to tracks container)
   */
  cursorY?: number;
  /**
   * Additional CSS class name
   */
  className?: string;
  /**
   * Frequency scale for spectrogram ruler
   * @default 'mel'
   */
  spectrogramScale?: SpectrogramScale;
  /**
   * Waveform ruler format (deprecated — use per-track waveformRulerFormat in TrackRulerConfig instead)
   * @default 'linear-amp'
   * @deprecated
   */
  waveformRulerFormat?: WaveformRulerFormat;
  /**
   * Tab indices for each track's ruler (aligned with tracks array).
   * -1 means not focusable (e.g. label tracks).
   */
  rulerTabIndices?: number[];
  /**
   * Callback when Tab is pressed on a ruler — move to next track's container.
   */
  onTabFromRuler?: (trackIndex: number) => void;
  /**
   * Callback when Shift+Tab is pressed on a ruler — move to same track's last clip.
   */
  onShiftTabFromRuler?: (trackIndex: number) => void;
  /**
   * Callback when ArrowUp/Down is pressed on a ruler — navigate to adjacent audio track's ruler.
   */
  onRulerNavigateVertical?: (trackIndex: number, direction: 1 | -1) => void;
  /**
   * Callback when Enter/Space is pressed on a ruler — open the flyout.
   */
  onRulerActivate?: (trackIndex: number, rect: DOMRect) => void;
  /**
   * Callback when a ruler gains focus — set focused track.
   */
  onRulerFocus?: (trackIndex: number) => void;
}

/**
 * VerticalRulerPanel component
 *
 * Panel on the right side of the canvas showing vertical amplitude rulers for each track.
 * Enabled by "Show vertical rulers" in the timeline ruler context menu.
 */
export const VerticalRulerPanel: React.FC<VerticalRulerPanelProps> = ({
  tracks,
  width = 32,
  headerHeight = 40,
  trackGap = 2,
  scrollY = 0,
  cursorY,
  className = '',
  spectrogramScale,
  waveformRulerFormat = 'linear-amp',
  rulerTabIndices,
  onTabFromRuler,
  onShiftTabFromRuler,
  onRulerNavigateVertical,
  onRulerActivate,
  onRulerFocus,
}) => {
  const { theme } = useTheme();
  const { activeProfile } = useAccessibilityProfile();
  // Collapse/expand tween — the same hook the panel and canvas run, so
  // the three columns move on the same commit. A row that just hid stays
  // mounted and shrinks; one that just appeared grows from zero.
  const collapse = useCollapseTransition(
    tracks.map((t) => t.height === 0),
    tracks.map((t) => t.id),
  );
  const TWEEN = `${GROUP_COLLAPSE_MS}ms ${GROUP_COLLAPSE_EASING}`;
  const isFlatNavigation = activeProfile.config.tabNavigation === 'sequential';
  const trackRefs = useRef<(HTMLDivElement | null)[]>([]);

  const trackIdle = compositeOver(theme.background.canvas.track.idle, theme.background.canvas.default);
  const trackSelected = compositeOver(theme.background.canvas.track.selected, theme.background.canvas.default);
  const style = {
    '--panel-width': `${width}px`,
    '--panel-header-height': `${headerHeight}px`,
    '--panel-track-gap': `${trackGap}px`,
    '--panel-header-bg': theme.background.surface.subtle,
    '--panel-header-border': theme.border.default,
    '--panel-canvas-bg': theme.background.canvas.default,
    '--panel-grid-border': theme.background.canvas.grid.major,
    // Solid pre-composited equivalents of the canvas track overlays.
    // The vertical ruler doesn't render a grid underneath so it
    // paints solid values that match what the canvas track pixel
    // composites to when the overlay hits the canvas floor — COMPUTED
    // FROM THE THEME (2026-10-13, "what colour is the track ruler over
    // on the right? Should be same bg color as dark mode canvas": the
    // values were hard-coded to the light theme's canvas, so in dark
    // mode the column sat a shade lighter than the canvas beside it).
    // Header (spacer) sits a shade darker than the body in every
    // state so the header vs body hierarchy stays legible.
    '--panel-track-idle': trackIdle,
    '--panel-track-selected': trackSelected,
    '--panel-track-spacer-idle': compositeOver('rgba(0, 0, 0, 0.14)', trackIdle),
    '--panel-track-spacer-selected': compositeOver('rgba(0, 0, 0, 0.14)', trackSelected),
  } as React.CSSProperties;

  return (
    <div className={`vertical-ruler-panel ${className}`} style={style}>
      {/* Header - fixed at top */}
      {headerHeight > 0 && (
        <div className="vertical-ruler-panel__header" />
      )}

      {/* Tracks container */}
      <div className="vertical-ruler-panel__tracks" style={{ transform: `translateY(-${scrollY}px)` }}>
        {/* Horizontal cursor line */}
        {cursorY !== undefined && (
          <div
            className="vertical-ruler-panel__cursor"
            style={{
              top: `${cursorY}px`,
              width: '100%',
            }}
          />
        )}

        {tracks.map((row, index) => {
          const hidingRow = collapse.hiding.has(index);
          const revealingRow = collapse.revealing.has(index);
          // A hidden row is 0 tall and draws nothing — unless it is
          // mid-tween, when it draws at its natural height inside a
          // clipped box so the ruler shrinks away rather than vanishing.
          const visibleLanes = (row.lanes ?? []).filter((l) => l.height > 0);
          const laneHeights = visibleLanes.map((l) => l.height);
          const headingHeight = row.lanesHeading && row.lanesHeading > 0 ? row.lanesHeading : 0;
          // Everything under the track's own part: the heading row's cell, then the lanes
          const laneSum = headingHeight + laneHeights.reduce((a, h) => a + h, 0);
          const fullRow = hidingRow && row.height === 0
            ? { ...row, height: row.naturalHeight ?? row.height }
            : row;
          // The track's own part of the row: the lanes take the rest
          const track = laneSum > 0 ? { ...fullRow, height: Math.max(0, fullRow.height - laneSum) } : fullRow;
          const outerHeight = hidingRow ? 0 : Math.max(0, row.height - laneSum);
          const rowTween: React.CSSProperties = hidingRow
            ? { overflow: 'hidden', transition: `height ${TWEEN}, margin-bottom ${TWEEN}` }
            : revealingRow
              ? { overflow: 'hidden', animation: `vrp-row-expand ${TWEEN}` }
              : {};
          // Per-track values, falling back to panel-level props, then defaults
          const format = track.waveformRulerFormat ?? waveformRulerFormat;
          const specScale = track.spectrogramScale ?? spectrogramScale ?? 'mel';
          const trackMinFreq = track.minFreq ?? getScaleMinFreq(specScale);
          const trackMaxFreq = track.maxFreq ?? 22050;

          // Determine ruler type label for accessibility
          const rulerTypeLabel = (track.trackType === 'label' || track.trackType === 'midi') ? '' :
            track.viewMode === 'spectrogram' ? 'frequency' :
            track.viewMode === 'split' ? 'frequency and amplitude' :
            format === 'linear-amp' ? 'amplitude' : 'dB';

          const rulerTabIndex = rulerTabIndices?.[index] ?? -1;
          const isFocusable = track.trackType !== 'label' && track.trackType !== 'midi' && rulerTabIndex !== -1;

          return (
          <React.Fragment key={track.id}>
            {/* Track ruler */}
            <div
              ref={(el) => (trackRefs.current[index] = el)}
              className={`vertical-ruler-panel__track ${
                track.selected ? 'vertical-ruler-panel__track--selected' : ''
              } ${
                track.focused ? 'vertical-ruler-panel__track--focused' : ''
              } ${track.containerFocused ? 'vertical-ruler-panel__track--container-focused' : ''}`}
              style={{
                // The focused track's bottom bar sits under its lanes (the
                // extended track header: lanes are part of the track)
                ...(laneSum > 0 ? { ['--vrp-lanes-height' as string]: `${laneSum}px` } : {}),
                height: `${outerHeight}px`,
                // The group floor (core's GROUP_END_PAD) — the panel and
                // canvas columns add the same below a group's last row.
                marginBottom: row.endPad && !hidingRow && laneSum === 0 ? `${row.endPad}px` : undefined,
                ...rowTween,
              }}
              tabIndex={isFocusable ? rulerTabIndex : undefined}
              role={isFocusable ? 'group' : undefined}
              aria-label={isFocusable ? `Track ${index + 1} ${rulerTypeLabel} ruler` : undefined}
              data-track-ruler-index={index}
              onFocus={isFocusable ? () => onRulerFocus?.(index) : undefined}
              onKeyDown={isFocusable ? (e: React.KeyboardEvent) => {
                // In flat-nav mode, Tab is routed by the EditorLayout
                // interceptor — the ruler must NOT redirect focus to
                // the next track wrapper, otherwise the next track's
                // header is bypassed entirely.
                if (!isFlatNavigation && e.key === 'Tab' && !e.shiftKey) {
                  e.preventDefault();
                  onTabFromRuler?.(index);
                } else if (!isFlatNavigation && e.key === 'Tab' && e.shiftKey) {
                  e.preventDefault();
                  onShiftTabFromRuler?.(index);
                } else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
                  e.preventDefault();
                  onRulerNavigateVertical?.(index, e.key === 'ArrowDown' ? 1 : -1);
                } else if (e.key === 'F10' && e.shiftKey) {
                  // Only Shift+F10 (the standard "context-menu"
                  // keystroke) opens the ruler flyout — Enter / Space
                  // were too easy to hit by accident while just
                  // tabbing past the ruler.
                  e.preventDefault();
                  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  onRulerActivate?.(index, rect);
                } else if (e.key === 'Escape') {
                  (e.currentTarget as HTMLElement).blur();
                }
              } : undefined}
            >
              {/* 20px spacer to align with clip header recess (hidden for label tracks and when track is too small) */}
              {track.trackType !== 'label' && track.trackType !== 'midi' && track.height > 44 && (
                <div className="vertical-ruler-panel__track-spacer" />
              )}

              {(track.trackType === 'label' || track.trackType === 'midi') ? (
                // Label/MIDI tracks - no ruler needed
                null
              ) : track.viewMode === 'split' ? (
                // Split view - frequency ruler on top, amplitude ruler on bottom
                (() => {
                  const splitRatio = track.channelSplitRatio ?? 0.5;
                  const spacerHeight = track.height > 44 ? 20 : 0;
                  const availableHeight = track.height - spacerHeight;
                  const topHeight = availableHeight * splitRatio;
                  const bottomHeight = availableHeight * (1 - splitRatio);

                  return (
                    <div className="vertical-ruler-panel__split">
                      <FrequencyRuler
                        height={topHeight}
                        minFreq={trackMinFreq}
                        maxFreq={trackMaxFreq}
                        scale={specScale}
                        position="right"
                        width={width}
                        headerHeight={0}
                      />
                      <div className="vertical-ruler-panel__split-divider" />
                      {format === 'linear-amp' ? (
                        <VerticalRuler
                          height={bottomHeight}
                          min={-1.0}
                          max={1.0}
                          majorDivisions={5}
                          minorDivisions={4}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      ) : (
                        <DbRuler
                          height={bottomHeight}
                          scale={format === 'logarithmic-db' ? 'logarithmic' : 'linear'}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      )}
                    </div>
                  );
                })()
              ) : track.viewMode === 'spectrogram' ? (
                // Spectrogram mode - frequency ruler
                <FrequencyRuler
                  height={track.height - (track.height > 44 ? 20 : 0)}
                  minFreq={trackMinFreq}
                  maxFreq={trackMaxFreq}
                  scale={specScale}
                  position="right"
                  width={width}
                  headerHeight={0}
                />
              ) : track.stereo ? (
                // Stereo track - two rulers stacked
                (() => {
                  const splitRatio = track.channelSplitRatio ?? 0.5;
                  const spacerHeight = track.height > 44 ? 20 : 0;
                  const availableHeight = track.height - spacerHeight;
                  const topHeight = availableHeight * splitRatio;
                  const bottomHeight = availableHeight * (1 - splitRatio);

                  return (
                    <div className="vertical-ruler-panel__stereo">
                      {format === 'linear-amp' ? (
                        <VerticalRuler
                          height={topHeight}
                          min={-1.0}
                          max={1.0}
                          majorDivisions={3}
                          minorDivisions={1}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      ) : (
                        <DbRuler
                          height={topHeight}
                          scale={format === 'logarithmic-db' ? 'logarithmic' : 'linear'}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      )}
                      <div className="vertical-ruler-panel__stereo-divider" />
                      {format === 'linear-amp' ? (
                        <VerticalRuler
                          height={bottomHeight}
                          min={-1.0}
                          max={1.0}
                          majorDivisions={3}
                          minorDivisions={1}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      ) : (
                        <DbRuler
                          height={bottomHeight}
                          scale={format === 'logarithmic-db' ? 'logarithmic' : 'linear'}
                          position="right"
                          width={width}
                          headerHeight={0}
                        />
                      )}
                    </div>
                  );
                })()
              ) : format === 'linear-amp' ? (
                // Waveform mode - amplitude ruler
                <VerticalRuler
                  height={track.height - (track.height > 44 ? 20 : 0)}
                  min={-1.0}
                  max={1.0}
                  majorDivisions={5}
                  minorDivisions={4}
                  position="right"
                  width={width}
                  headerHeight={0}
                />
              ) : (
                // Waveform mode - dB ruler
                <DbRuler
                  height={track.height - (track.height > 44 ? 20 : 0)}
                  scale={format === 'logarithmic-db' ? 'logarithmic' : 'linear'}
                  position="right"
                  width={width}
                  headerHeight={0}
                />
              )}
            </div>

            {/* The track's automation lanes: a 1px seam, then the lane's own scale */}
            {laneSum > 0 && !(hidingRow && row.height === 0) && (
              <div style={{ marginBottom: row.endPad && !hidingRow ? `${row.endPad}px` : undefined }}>
                {headingHeight > 0 && (
                  <div
                    data-ruler-lanes-heading=""
                    className="vertical-ruler-panel__lane"
                    style={{ height: `${headingHeight}px`, paddingTop: `${AUTOMATION_LANE_SEAM}px`, boxSizing: 'border-box' }}
                  >
                    {/* Blank, in the track's tone: nothing to measure here */}
                    <div style={{ height: `${headingHeight - AUTOMATION_LANE_SEAM}px`, background: track.selected ? 'var(--panel-track-selected)' : 'var(--panel-track-idle)' }} />
                  </div>
                )}
                {laneHeights.map((h, li) => (
                  <div
                    key={li}
                    data-ruler-lane=""
                    data-lane-selected={visibleLanes[li]?.selected ? '' : undefined}
                    className="vertical-ruler-panel__lane"
                    // The lane's 1px seam is its top padding: the floor shows through
                    style={{ height: `${h}px`, paddingTop: `${AUTOMATION_LANE_SEAM}px`, boxSizing: 'border-box' }}
                  >
                    <div
                      data-ruler-lane-body=""
                      style={{
                        height: `${h - AUTOMATION_LANE_SEAM}px`,
                        position: 'relative',
                        overflow: 'hidden',
                        // The selected lane: the accent's tint over the track's tone
                        background: visibleLanes[li]?.selected
                          ? `linear-gradient(color-mix(in srgb, ${theme.accent.primary} 18%, transparent), color-mix(in srgb, ${theme.accent.primary} 18%, transparent)), var(--panel-track-selected)`
                          : track.selected ? 'var(--panel-track-selected)' : 'var(--panel-track-idle)',
                      }}
                    >
                      {visibleLanes[li]?.kind !== 'none' && (
                        <EnvelopeDbRuler
                          height={h - AUTOMATION_LANE_SEAM}
                          width={width}
                          kind={visibleLanes[li]?.kind === 'pan' ? 'pan' : visibleLanes[li]?.kind === 'linear' ? 'linear' : 'db'}
                          range={visibleLanes[li]?.kind === 'linear' ? { min: visibleLanes[li]?.min ?? 0, max: visibleLanes[li]?.max ?? 1 } : undefined}
                        />
                      )}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Track gap — except after the last track, and never after a
                hidden row (a collapsed group's children take no space,
                gap included). Mid-tween the gap shrinks or grows with
                its row so the column's total height follows the same
                curve as the other two. */}
            {index < tracks.length - 1 && (row.height !== 0 || hidingRow) && (
              <div
                className="vertical-ruler-panel__track-gap"
                style={
                  hidingRow
                    ? { height: 0, transition: `height ${TWEEN}` }
                    : revealingRow
                      ? { animation: `vrp-row-expand ${TWEEN}` }
                      : undefined
                }
              />
            )}
          </React.Fragment>
        );
        })}
      </div>
    </div>
  );
};

export default VerticalRulerPanel;
