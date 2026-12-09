// Preload runs in the renderer process before page scripts, in a sandboxed
// context that can still use electron's contextBridge + ipcRenderer. We
// expose a tiny `window.electronMenu.onCommand(cb)` so the renderer can
// subscribe to native-menu clicks (File > Save, etc.) without granting it
// any other privileges.
const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronMenu', {
  onCommand: (cb) => {
    const listener = (_event, command) => cb(command);
    ipcRenderer.on('menu:command', listener);
    return () => ipcRenderer.removeListener('menu:command', listener);
  },
});

// Window-level commands the renderer can ask the main process to perform.
// Kept narrow on purpose — only what the UI explicitly needs.
contextBridge.exposeInMainWorld('electronShell', {
  openNewWindow: () => ipcRenderer.send('window:open-new'),
  // The renderer draws the title bar, the traffic lights inset over it
  // (macOS only — main.cjs hides the native bar there; 2026-11-11)
  customTitleBar: process.platform === 'darwin',
  // …and the window is vibrant under it: the bar may be see-through
  titleBarVibrancy: process.platform === 'darwin',
  // The window's native appearance follows the app's theme (2026-11-11)
  setAppearance: (mode) => ipcRenderer.send('window:set-appearance', mode),
  // Unsaved changes hold the window open (2026-12-09): the page says
  // whether it has any; a close is then handed to it, and it confirms or
  // cancels once it has asked
  setUnsaved: (unsaved) => ipcRenderer.send('window:set-unsaved', !!unsaved),
  onCloseRequested: (handler) => {
    const listener = () => handler();
    ipcRenderer.on('window:close-requested', listener);
    return () => ipcRenderer.removeListener('window:close-requested', listener);
  },
  confirmClose: () => ipcRenderer.send('window:confirm-close'),
  cancelClose: () => ipcRenderer.send('window:cancel-close'),
  // The microphone's OS permission (2026-11-04): 'granted' | 'denied' |
  // 'restricted' | 'not-determined' | 'unknown'; a request prompts while
  // undetermined; the settings call opens the OS's microphone privacy pane
  microphoneAccessStatus: () => ipcRenderer.invoke('mic:access-status'),
  requestMicrophoneAccess: () => ipcRenderer.invoke('mic:request-access'),
  openMicrophoneSettings: () => ipcRenderer.invoke('mic:open-settings'),
  // The native context-menu event, for right-clicks the drag region eats
  // (2026-11-17): handler gets { x, y } in CSS pixels; returns unsubscribe
  onContextMenuFallback: (handler) => {
    const listener = (_event, point) => handler(point);
    ipcRenderer.on('window:context-menu', listener);
    return () => ipcRenderer.removeListener('window:context-menu', listener);
  },
});

// The Files panel (2026-11-30): read-only, and only inside the folders on
// its list — main decides (fileBridge.cjs), never the renderer.
contextBridge.exposeInMainWorld('electronFiles', {
  places: () => ipcRenderer.invoke('files:places'),
  list: (id) => ipcRenderer.invoke('files:list', id),
  read: (id) => ipcRenderer.invoke('files:read', id),
  addFolder: () => ipcRenderer.invoke('files:add-folder'),
  removeFolder: (id) => ipcRenderer.invoke('files:remove-folder', id),
  reveal: (id) => ipcRenderer.invoke('files:reveal', id),
});

// Projects are files (2026-12-09): main writes and reads them, only at
// paths picked in its own Save as / Open dialogs (projectFiles.cjs).
contextBridge.exposeInMainWorld('electronProjectFiles', {
  chooseSave: (name) => ipcRenderer.invoke('project-files:choose-save', name),
  chooseOpen: () => ipcRenderer.invoke('project-files:choose-open'),
  write: (path, bytes) => ipcRenderer.invoke('project-files:write', path, bytes),
  read: (path) => ipcRenderer.invoke('project-files:read', path),
  exists: (paths) => ipcRenderer.invoke('project-files:exists', paths),
  rename: (path, name) => ipcRenderer.invoke('project-files:rename', path, name),
  forget: (path) => ipcRenderer.invoke('project-files:forget', path),
  reveal: (path) => ipcRenderer.invoke('project-files:reveal', path),
  // The recovery folder (2026-12-09): audio in no project file yet
  recoveryWrite: (projectId, clipId, bytes) => ipcRenderer.invoke('project-recovery:write', projectId, clipId, bytes),
  recoveryRead: (projectId) => ipcRenderer.invoke('project-recovery:read', projectId),
  recoveryClear: (projectId) => ipcRenderer.invoke('project-recovery:clear', projectId),
  recoveryPrune: (keep) => ipcRenderer.invoke('project-recovery:prune', keep),
});

// Browser-first sign-in (RFC 8252 loopback). The renderer opens muse-id's
// /authorize in the SYSTEM browser; the redirect back lands on this app's
// loopback server, which relays `{ code, state, error }` here over IPC so
// the renderer — which holds the PKCE verifier — can finish the exchange.
// `http://127.0.0.1:<port>` of whichever local server carries the relay
// route (the app server when packaged; a relay-only server in dev, where
// Vite serves the renderer). Passed by main.cjs as a process argument
// rather than fetched over IPC, so reading it can never block.
const callbackOriginArg = process.argv.find((a) => a.startsWith('--oauth-callback-origin='));
const callbackOrigin = callbackOriginArg ? callbackOriginArg.slice('--oauth-callback-origin='.length) : '';

contextBridge.exposeInMainWorld('electronOAuth', {
  // The renderer builds its redirect_uri from this rather than its own
  // origin. Null when the relay isn't running (never, in practice).
  callbackOrigin: callbackOrigin || null,
  onCallback: (cb) => {
    const listener = (_event, payload) => cb(payload);
    ipcRenderer.on('oauth:callback', listener);
    return () => ipcRenderer.removeListener('oauth:callback', listener);
  },
});
