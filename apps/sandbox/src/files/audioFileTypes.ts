/** The audio a project can take, by extension: what the Files panel lists
 *  and what a drop from the desktop accepts. Keep in step with
 *  AUDIO_EXTENSIONS in apps/desktop/src/fileBridge.cjs. */
export const AUDIO_EXTENSIONS = ['wav', 'wave', 'aif', 'aiff', 'aifc', 'mp3', 'm4a', 'aac', 'flac', 'ogg', 'oga', 'opus', 'webm'] as const;

export const fileExtension = (name: string): string => {
  const dot = name.lastIndexOf('.');
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : '';
};

export const isAudioFileName = (name: string): boolean =>
  (AUDIO_EXTENSIONS as readonly string[]).includes(fileExtension(name));

/** A clip is named after its file, without the extension */
export const clipNameOf = (fileName: string): string => fileName.replace(/\.[^/.]+$/, '');

export function formatFileSize(bytes: number): string {
  if (bytes < 1000) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1000;
  let unit = 0;
  while (value >= 999.5 && unit < units.length - 1) { value /= 1000; unit += 1; }
  return `${value < 10 ? value.toFixed(1) : Math.round(value)} ${units[unit]}`;
}

/** m:ss, rounded down; h:mm:ss past an hour */
export function formatFileDuration(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const ss = String(s % 60).padStart(2, '0');
  const m = Math.floor(s / 60);
  return m < 60 ? `${m}:${ss}` : `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${ss}`;
}
