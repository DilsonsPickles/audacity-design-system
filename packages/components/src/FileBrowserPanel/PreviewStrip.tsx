import React from 'react';
import { Icon } from '../Icon';
import { GhostButton } from '../GhostButton';
import type { FileBrowserPreview } from './types';

const formatTime = (seconds: number): string => {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const WAVE_H = 24;

export interface PreviewStripProps {
  /** Null = no file yet: the strip keeps its place, empty */
  preview: FileBrowserPreview | null;
  getPosition: () => number | null;
  onToggle: (id: string) => void;
  onSeek: (id: string, seconds: number) => void;
  autoPlay: boolean;
  onAutoPlayChange: (on: boolean) => void;
}

/** One thin line along the panel's foot (2026-12-01, Ableton's: "I prefer how
 *  ableton looks… I don't like how we've styled it so big"): the headphone
 *  switch, play / stop, the file's outline and its time. */
export function PreviewStrip({ preview, getPosition, onToggle, onSeek, autoPlay, onAutoPlayChange }: PreviewStripProps) {
  return (
    <div className="file-browser__preview" data-file-preview={preview?.status ?? 'none'}>
      <button
        type="button"
        className="file-browser__listen"
        aria-pressed={autoPlay}
        aria-label="Play files as I select them"
        title="Play files as I select them"
        onClick={() => onAutoPlayChange(!autoPlay)}
      >
        <Icon name="headphones" size={16} />
      </button>
      {preview ? <Outline preview={preview} getPosition={getPosition} onToggle={onToggle} onSeek={onSeek} /> : <span className="file-browser__wave-none" />}
    </div>
  );
}

/** The previewed file: a press on its outline plays from there */
function Outline({ preview, getPosition, onToggle, onSeek }: Pick<PreviewStripProps, 'getPosition' | 'onToggle' | 'onSeek'> & { preview: FileBrowserPreview }) {
  const [position, setPosition] = React.useState(0);
  const getRef = React.useRef(getPosition);
  getRef.current = getPosition;
  const playing = preview.status === 'playing';
  React.useEffect(() => {
    if (!playing) { setPosition(0); return; }
    let frame = 0;
    const tick = () => {
      const at = getRef.current();
      if (at !== null) setPosition(at);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [playing, preview.id]);

  const fraction = preview.duration > 0 ? Math.min(1, position / preview.duration) : 0;
  const ready = preview.status === 'ready' || playing;
  const n = preview.peaks.length;
  // One filled outline, so it holds together at any width (a line a peak came
  // apart into dots in the wide drawer)
  const reach = (p: number) => Math.max(0.5, p * (WAVE_H / 2));
  const path = n === 0 ? '' : `M${preview.peaks.map((p, i) => `${i} ${WAVE_H / 2 - reach(p)}`).join('L')}L${
    preview.peaks.map((p, i) => `${i} ${WAVE_H / 2 + reach(p)}`).reverse().join('L')}Z`;
  const nudge = (seconds: number) => onSeek(preview.id, Math.max(0, Math.min(preview.duration, position + seconds)));

  return (
    <>
      <GhostButton size="compact" icon={playing ? 'stop' : 'play'} ariaLabel={playing ? `Stop ${preview.name}` : `Play ${preview.name}`} disabled={!ready} onClick={() => onToggle(preview.id)} />
      {preview.status === 'loading' || preview.status === 'error' ? (
        <span className="file-browser__preview-note" role="status">
          {preview.status === 'loading' ? 'Loading…' : 'This file could not be read as audio'}
        </span>
      ) : (
        <>
          <div
            className="file-browser__wave"
            role="slider"
            tabIndex={0}
            aria-label="Preview position"
            aria-valuemin={0}
            aria-valuemax={Math.round(preview.duration * 10) / 10}
            aria-valuenow={Math.round(position * 10) / 10}
            aria-valuetext={`${formatTime(position)} of ${formatTime(preview.duration)}`}
            onPointerDown={(e) => {
              if (e.button !== 0) return;
              const rect = e.currentTarget.getBoundingClientRect();
              if (rect.width > 0) onSeek(preview.id, ((e.clientX - rect.left) / rect.width) * preview.duration);
            }}
            onKeyDown={(e) => {
              if (e.metaKey || e.ctrlKey || e.altKey) return;
              if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
              e.preventDefault();
              e.stopPropagation();
              nudge((e.key === 'ArrowRight' ? 1 : -1) * (e.shiftKey ? 15 : 1));
            }}
          >
            {n > 0 && (
              <svg viewBox={`0 0 ${Math.max(1, n - 1)} ${WAVE_H}`} preserveAspectRatio="none" aria-hidden="true">
                <path d={path} className="file-browser__wave-rest" />
                <path d={path} className="file-browser__wave-played" style={{ clipPath: `inset(0 ${(1 - fraction) * 100}% 0 0)` }} />
              </svg>
            )}
          </div>
          <span className="file-browser__time">{formatTime(playing ? position : preview.duration)}</span>
        </>
      )}
    </>
  );
}
