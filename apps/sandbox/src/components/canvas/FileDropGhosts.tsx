import type { FileDropGhost } from '../../files/useFileDrop';

/** Where the files in hand will land (2026-11-30) */
export function FileDropGhosts({ ghosts, color }: { ghosts: FileDropGhost[]; color: string }) {
  return (
    <>
      {ghosts.map((g, i) => (
        <div
          key={i}
          aria-hidden="true"
          data-file-drop-ghost
          style={{
            position: 'absolute', left: g.left, top: g.top, width: g.width, height: g.height, boxSizing: 'border-box',
            border: `1px solid ${color}`, borderRadius: 4, background: `color-mix(in srgb, ${color} 24%, transparent)`,
            // Over the clips (the stereo divider's 900), under the playhead
            zIndex: 940, pointerEvents: 'none', overflow: 'hidden',
          }}
        >
          <span
            style={{
              display: 'block', padding: '0 6px', height: 20, lineHeight: '20px', fontSize: 12, color: '#fff', background: color,
              whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis',
            }}
          >
            {g.name}
          </span>
        </div>
      ))}
    </>
  );
}
