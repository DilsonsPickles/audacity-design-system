// Electron main process for the Audacity 4 desktop shell.
//
// Why this file exists at all: hosting the sandbox in Electron (rather
// than a browser tab) makes the moose-hub / adieu HTTP traffic feel like
// it's coming from a desktop app rather than from a website that happens
// to be online. The renderer itself is unchanged — Electron just gives us
// a window, a native dock entry, and a stable origin for OAuth + cookies.
//
// In dev we point the BrowserWindow at the Vite dev server. In prod we
// spin up a tiny Express server on the main process that serves the
// pre-built sandbox over http://, then load that. We deliberately avoid
// `file://` because:
//   - adieu's session cookie is SameSite=None; Secure, which the browser
//     refuses to set for a file:// origin;
//   - moose-hub's OAuth-PKCE flow validates the registered redirect URI,
//     and only loopback http URIs are on the allowlist;
//   - CORS rules treat file:// as a null origin, which would block every
//     cross-origin fetch the sandbox makes.
// A loopback http server sidesteps all three with no allowlist changes.

const { app, BrowserWindow, shell, Menu, ipcMain, systemPreferences, nativeTheme, dialog } = require('electron');
const { createFileBridge } = require('./fileBridge.cjs');
const { createProjectFiles, PROJECT_FILE_EXTENSION } = require('./projectFiles.cjs');
const { createProjectRecovery } = require('./projectRecovery.cjs');
const { menuTargetWindow } = require('./menuTarget.cjs');
const path = require('node:path');
const net = require('node:net');

const DEV_URL = 'http://localhost:5173';
const PREFERRED_PORT = 5173;

// Find a usable loopback port. Prefer 5173 (matches moose-hub's OAuth
// allowlist) but fall back to whatever the OS gives us if it's taken.
// Loopback redirect URIs are spec-allowed for native OAuth clients
// (RFC 8252 §7.3), so any localhost port is acceptable to moose-hub —
// 5173 just keeps us aligned with the dev flow.
function findFreePort(preferred) {
  return new Promise((resolve) => {
    const tryPort = (port) => {
      const tester = net.createServer();
      tester.unref();
      tester.on('error', () => {
        if (port === preferred) tryPort(0);
        else resolve(null);
      });
      tester.listen(port, '127.0.0.1', () => {
        const actual = tester.address().port;
        tester.close(() => resolve(actual));
      });
    };
    tryPort(preferred);
  });
}

async function startLocalRendererServer() {
  // Lazy-require so dev mode (which never hits this path) doesn't pay the
  // Express startup cost.
  const express = require('express');
  // In a packaged build the sandbox dist lives in
  // process.resourcesPath/renderer; in a dev electron-builder unpacked
  // run it can also be reached via the relative path inside the asar.
  const rendererDir = app.isPackaged
    ? path.join(process.resourcesPath, 'renderer')
    : path.resolve(__dirname, '..', '..', 'sandbox', 'dist');

  const server = express();
  server.disable('x-powered-by');
  server.use(express.static(rendererDir, { index: 'index.html' }));

  attachOAuthRelay(server);

  // SPA fallback — the sandbox uses client-side routing.
  server.get('*', (_req, res) => {
    res.sendFile(path.join(rendererDir, 'index.html'));
  });

  const port = await findFreePort(PREFERRED_PORT);
  return new Promise((resolve, reject) => {
    const listener = server.listen(port, '127.0.0.1', () => {
      oauthCallbackOrigin = `http://127.0.0.1:${port}`;
      resolve(`http://localhost:${port}`);
    });
    listener.on('error', reject);
  });
}

// The loopback origin muse-id should redirect back to. Set once whichever
// server carries the relay route is listening, and handed to each window's
// preload as a process argument (see createWindow) — NOT over IPC: a
// synchronous IPC ask from the preload would block the renderer forever if
// it ever ran against a main process without the handler (e.g. a preload
// re-executed by a page reload after the source changed under a running
// app). muse-id registers `http://127.0.0.1/oauth/callback` as an
// any-port TEMPLATE (RFC 8252), so the port is free to vary.
let oauthCallbackOrigin = null;

// Dev mode: the renderer is served by Vite, which knows nothing about the
// relay — so run a relay-only server on a free loopback port. Packaged
// builds attach the same route to the app server instead.
async function startOAuthRelayServer() {
  const express = require('express');
  const server = express();
  server.disable('x-powered-by');
  attachOAuthRelay(server);
  const port = await findFreePort(0);
  return new Promise((resolve, reject) => {
    const listener = server.listen(port, '127.0.0.1', () => {
      oauthCallbackOrigin = `http://127.0.0.1:${listener.address().port}`;
      resolve(oauthCallbackOrigin);
    });
    listener.on('error', reject);
  });
}

// Browser-first Muse ID sign-in: the renderer opens muse-id's /authorize
// in the SYSTEM browser, and muse-id redirects back to this loopback
// origin's /oauth/callback — in that browser, not in our window. Relay
// the code+state to the renderer over IPC (it holds the PKCE verifier)
// and hand the browser tab a "you can close this" page. Only muse-id
// returns are intercepted (their state carries the `mid.` prefix —
// see muse-id-client.ts); moose-hub's own OAuth callback still loads
// inside the app's iframe flow and must fall through to the SPA.
function attachOAuthRelay(server) {
  server.get('/oauth/callback', (req, res, next) => {
    const state = typeof req.query.state === 'string' ? req.query.state : '';
    // Provider prefixes this relay serves: muse-id ('mid.') and adieu
    // ('adu.'). Anything else falls through — the relay is not a general
    // redirect sink.
    if (!state.startsWith('mid.') && !state.startsWith('adu.')) return next();
    const win = BrowserWindow.getAllWindows()[0];
    if (win) {
      win.webContents.send('oauth:callback', {
        code: typeof req.query.code === 'string' ? req.query.code : undefined,
        state,
        error: typeof req.query.error === 'string' ? req.query.error : undefined,
      });
      if (win.isMinimized()) win.restore();
      win.focus();
    }
    res.type('html').send(
      '<!doctype html><meta charset="utf-8"><title>Audacity</title>' +
        '<body style="margin:0;display:flex;align-items:center;justify-content:center;height:100vh;' +
        'font-family:Inter,-apple-system,system-ui,sans-serif;background:#0f1116;color:#f4f5f9">' +
        '<div style="text-align:center"><div style="font-size:18px;font-weight:600;margin-bottom:8px">' +
        (state && !req.query.error
          ? state.startsWith('adu.')
            ? 'You’re signed in to audio.com'
            : 'You’re signed in with your Muse ID'
          : 'Sign-in didn’t complete') +
        '</div><div style="font-size:13px;opacity:.75">You can close this tab and return to Audacity.</div></div>' +
        '<script>setTimeout(function(){try{window.close()}catch(e){}},1500)</script></body>',
    );
  });
}

function createWindow(url) {
  const win = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 480,
    minHeight: 320,
    title: 'Audacity 4',
    backgroundColor: '#1D1D1F',
    // THE APP DRAWS ITS OWN TITLE BAR ON macOS (2026-11-11, "a custom app
    // header which includes the electron window's three dots. Like the
    // Figma header where the project tab header is part of the
    // application shell"): the native bar is hidden, the traffic lights
    // stay, inset over the renderer's 40px title bar (AppTitleBar), which
    // carries the tabs and is the window's drag region. Other platforms
    // keep the native frame.
    ...(process.platform === 'darwin'
      ? {
          titleBarStyle: 'hiddenInset',
          // (y = the bar's middle − 8: the dot sits 2pt below the button's
          // frame and is 12pt — a 36px bar since 2026-11-19, so 10; it was
          // 12 for the 40px bar, 6 for an hour at 28px)
          trafficLightPosition: { x: 12, y: 10 },
          // THE TITLE BAR IS GLASS (2026-11-11, "try vibrancy on the title
          // bar"): the native under-window material, which shows only
          // where the page is transparent — the renderer leaves the bar's
          // 32px see-through and paints everything below it solid. The
          // window's own background must be clear for it to show.
          vibrancy: 'under-window',
          visualEffectState: 'followWindow',
          backgroundColor: '#00000000',
        }
      : {}),
    webPreferences: {
      // The sandbox is pure browser code; we never expose Node APIs to
      // it. Keeps the renderer untrusted and matches the assumptions of
      // the OAuth + adieu cookie flows.
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // Preload exposes window.electronMenu.onCommand so the renderer
      // can subscribe to native menu clicks (File > Save, etc.).
      preload: path.join(__dirname, 'preload.cjs'),
      // Read by preload.cjs from process.argv — see oauthCallbackOrigin.
      additionalArguments: [`--oauth-callback-origin=${oauthCallbackOrigin ?? ''}`],
    },
  });

  // Open external links in the system browser rather than spawning a
  // second BrowserWindow — keeps "View on audio.com" feeling like a
  // normal handoff to the user's default browser.
  /** Minimum sizes for popouts whose content needs more than a panel's */
  const POPOUT_MIN_SIZES = {
    // Plot spectrum narrows to 674, its settings and buttons still on one row
    // (2026-12-29; 400 from 2026-12-09; PlotSpectrumWindow's MIN_WIDTH), and can't be made shorter than it opens
    // (the spec's AC9): it opens 680 tall (913 until 2026-12-29, "Again, I
    // think it's too tall"; 868 / 760 before the preset bar)
    'audacity-panel-popout-Plot-spectrum': { minWidth: 674, minHeight: 680 },
    'audacity-panel-popout-Spectrum-analyzer': { minWidth: 480, minHeight: 400 },
  };
  win.webContents.setWindowOpenHandler(({ url: target, frameName }) => {
    if (/^https?:\/\//.test(target)) {
      void shell.openExternal(target);
      return { action: 'deny' };
    }
    // A dropdown list that would clip at its window's edge opens as its
    // own tiny frameless child window and drops PAST the edge, like a
    // native menu (2026-11-17, "I want those dropdowns dropping down and
    // overlapping the window"; Dropdown.tsx opens with this prefix)
    if (frameName && frameName.startsWith('audacity-dropdown-popout')) {
      return { action: 'allow', overrideBrowserWindowOptions: dropdownPopoutOptions(win) };
    }
    // Panel popouts (PopoutPanel.tsx opens with this frame-name prefix)
    // become FRAMELESS child windows — the panel draws its own header,
    // which carries the drag region and close button.
    if (frameName && frameName.startsWith('audacity-panel-popout')) {
      return {
        action: 'allow',
        overrideBrowserWindowOptions: {
          frame: false,
          resizable: true,
          // NEVER FULL SCREEN (2026-11-17: the shell died with SIGTRAP —
          // AppKit's enter-full-screen transition sends
          // _surrenderToolbarViewForFullScreenWindow to the window's frame,
          // which a frameless window's NativeWidgetMacNSWindowBorderlessFrame
          // does not implement; View › Toggle Full Screen (⌃⌘F) acts on the
          // focused window, so a focused popout took the app down). A tool
          // window has no use for full screen anyway; zoom still maximises.
          fullscreenable: false,
          // a popout with a known content has its own floor (2026-11-16,
          // Plot spectrum: "a sensible min width"); panels keep 240 × 200
          ...(POPOUT_MIN_SIZES[frameName] ?? { minWidth: 240, minHeight: 200 }),
          // The renderer draws its own 4px corner radius (PopoutPanel),
          // matching the app's dialogs — macOS's default frameless
          // rounding is far larger. Square OS corners + a transparent
          // window let that radius show; the shadow follows the
          // opaque content shape.
          transparent: true,
          roundedCorners: false,
          // Tool-palette behavior: as a CHILD of the main window the
          // panel always stays above it (but never above other apps,
          // which plain alwaysOnTop would do) and closes with it
          parent: win,
        },
      };
    }
    return { action: 'allow' };
  });

  // NOTE on popout drag-to-dock: the panel popouts are dragged by a
  // JS pointer-capture drag in their own header (PopoutPanel.tsx),
  // NOT a native -webkit-app-region drag — a native drag would starve
  // the renderer of mouse events, and forwarding the child window's
  // 'move'/'moved' from here can't work either: on macOS 'moved' fires
  // continuously during the drag, so there is no reliable release
  // signal in the main process.
  // RIGHT-CLICK REACHES THE TITLE BAR (2026-11-17, "Why can't I right
  // click top-right area?"): the custom title bar is a -webkit-app-region:
  // drag strip, and Chromium does not deliver right-clicks there as DOM
  // events — but the webContents' native context-menu event still fires.
  // Forward the point; the renderer synthesises a DOM contextmenu at it
  // unless a genuine one already arrived (everywhere else it does).
  win.webContents.on('context-menu', (_event, params) => {
    win.webContents.send('window:context-menu', { x: params.x, y: params.y });
  });

  // UNSAVED CHANGES HOLD THE WINDOW OPEN (2026-12-09, projects are files):
  // while the page says it has any, a close is handed to the page, which
  // asks Save / Don't save / Cancel and then confirms the close itself.
  // A page that is loading again has said nothing yet, so it holds nothing.
  win.on('close', (event) => {
    if (!unsavedWindows.has(win.id) || closeConfirmed.has(win.id)) return;
    event.preventDefault();
    if (quitting) resumeQuit = true;
    quitting = false;
    win.webContents.send('window:close-requested');
  });
  const windowId = win.id;
  win.on('closed', () => { unsavedWindows.delete(windowId); closeConfirmed.delete(windowId); });
  win.webContents.on('did-start-loading', () => { unsavedWindows.delete(windowId); });

  win.loadURL(url);
  return win;
}

function setApplicationMenu() {
  // Mirrors the renderer's in-app File / View / Effect / Generate / Record /
  // Tools menus so the Electron build has the same commands the browser
  // build exposes via ApplicationHeader. Each custom item posts an IPC
  // command on `menu:command`; the renderer routes it to the existing
  // handler (see App.tsx → window.electronMenu.onCommand).
  //
  // We don't try to sync checkmark state — Electron menus are static
  // unless rebuilt, and the renderer is the source of truth anyway.
  const isMac = process.platform === 'darwin';
  // A command goes to the MAIN window of whichever window is in front: a
  // popout has no menu bridge (menuTarget.cjs)
  const send = (command) => (_item, focusedWindow) => {
    const target = menuTargetWindow(focusedWindow, BrowserWindow.getAllWindows());
    target?.webContents.send('menu:command', command);
  };
  const template = [
    ...(isMac
      ? [{
          label: app.name,
          submenu: [
            { role: 'about' },
            { type: 'separator' },
            { role: 'hide' },
            { role: 'hideOthers' },
            { role: 'unhide' },
            { type: 'separator' },
            { role: 'quit' },
          ],
        }]
      : []),
    {
      label: 'File',
      submenu: [
        { label: 'Open Project…', accelerator: 'CmdOrCtrl+O', click: send('file:open') },
        { label: 'Import…', accelerator: 'CmdOrCtrl+I', click: send('file:import') },
        { label: 'Save Project', accelerator: 'CmdOrCtrl+S', click: send('file:save') },
        // Save Project As… (2026-11-16): the chord is the renderer's, as the
        // zoom items' are — shown here, handled there, never twice
        { label: 'Save Project As…', accelerator: 'CmdOrCtrl+Shift+S', registerAccelerator: false, click: send('file:save-as') },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
        { type: 'separator' },
        { label: 'Edit Labels…', accelerator: 'CmdOrCtrl+B', click: send('edit:labels') },
        // Shown, not registered (the zoom items' pattern): the keypress is
        // the renderer's, a menu click goes through the bridge (2026-12-01)
        { label: 'Group Clips', accelerator: 'CmdOrCtrl+G', registerAccelerator: false, click: send('edit:group-clips') },
        { label: 'Ungroup Clips', accelerator: 'CmdOrCtrl+Shift+G', registerAccelerator: false, click: send('edit:ungroup-clips') },
        { type: 'separator' },
        { label: 'Preferences…', accelerator: 'CmdOrCtrl+,', click: send('edit:preferences') },
      ],
    },
    {
      label: 'View',
      submenu: [
        { label: 'Show Effects', click: send('view:toggle-effects') },
        { label: 'Show RMS in Waveform', click: send('view:toggle-rms') },
        { label: 'Show Vertical Rulers', click: send('view:toggle-rulers') },
        { label: 'Show Quick Fade Handles', click: send('view:toggle-quick-fade-handles') },
        { label: 'Show Piano Roll', click: send('view:toggle-piano-roll') },
        { type: 'separator' },
        // the toolbar editor's menu-bar door (2026-11-18: the cog left the
        // default layout)
        { label: 'Files', click: send('view:files') },
        { label: 'Edit Toolbars…', click: send('view:edit-toolbars') },
        { label: 'Edit Toolbars as List…', click: send('view:edit-toolbars-list') },
        { type: 'separator' },
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        // The app's horizontal zoom, not Chromium's page zoom (2026-10-12):
        // the shortcut is shown but NOT registered here, so the keypress
        // reaches the renderer's one handler (useKeyboardShortcuts) and
        // nothing fires twice — a menu click goes through the bridge.
        { label: 'Zoom In', accelerator: 'CmdOrCtrl+=', registerAccelerator: false, click: send('view:zoom-in') },
        { label: 'Zoom Out', accelerator: 'CmdOrCtrl+-', registerAccelerator: false, click: send('view:zoom-out') },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    {
      label: 'Tracks',
      submenu: [
        { label: 'Group Selected Tracks', click: send('tracks:group-selected') },
      ],
    },
    {
      label: 'Record',
      submenu: [
        { label: 'Enable Lead-In Time', click: send('record:toggle-lead-in') },
      ],
    },
    {
      label: 'Effect',
      submenu: [
        { label: 'Manage Plugins…', click: send('effect:manage-plugins') },
      ],
    },
    {
      label: 'Generate',
      submenu: [
        { label: 'Tone…', click: send('generate:tone') },
      ],
    },
    {
      label: 'Analyze',
      submenu: [
        { label: 'Plot Spectrum…', click: send('analyze:plot-spectrum') },
        { label: 'Spectrum Analyzer…', click: send('analyze:spectrum-analyzer') },
      ],
    },
    {
      label: 'Tools',
      submenu: [
        { label: 'Manage Macros…', click: send('tools:manage-macros') },
      ],
    },
    // Help › Debug panel… (2026-11-11 — the Debug tab moved here)
    {
      label: 'Help',
      submenu: [
        { label: 'Debug Panel…', click: send('help:debug-panel') },
      ],
    },
    {
      label: 'Window',
      submenu: [
        { role: 'minimize' },
        { role: 'zoom' },
        ...(isMac ? [{ type: 'separator' }, { role: 'front' }] : [{ role: 'close' }]),
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// THE MICROPHONE'S OS PERMISSION (2026-11-04, "nothing is being recorded"):
// macOS keys the grant to the app, and a denied one never prompts again —
// the renderer's getUserMedia just fails. Ask once at launch while the
// answer is undetermined, and let the renderer read the status and open
// the Privacy pane, so a refusal can be explained instead of swallowed.
const microphoneAccessStatus = () => (
  process.platform === 'darwin' || process.platform === 'win32'
    ? systemPreferences.getMediaAccessStatus('microphone')
    : 'granted'
);
// THE WINDOW'S APPEARANCE FOLLOWS THE APP'S THEME (2026-11-11): the title
// bar's vibrancy, the traffic lights and the native menus are drawn in the
// OS appearance, so a light app on a Dark Mode Mac got a dark glass bar. The
// renderer says its theme ('light' | 'dark'); 'system' hands it back.
ipcMain.on('window:set-appearance', (_e, mode) => {
  if (mode === 'light' || mode === 'dark' || mode === 'system') nativeTheme.themeSource = mode;
});
ipcMain.handle('mic:access-status', () => microphoneAccessStatus());
ipcMain.handle('mic:request-access', async () => (
  process.platform === 'darwin' ? systemPreferences.askForMediaAccess('microphone') : true
));
ipcMain.handle('mic:open-settings', () => shell.openExternal(
  process.platform === 'darwin'
    ? 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone'
    : 'ms-settings:privacy-microphone',
));

// Windows whose page has unsaved changes, and those it has agreed to close
const unsavedWindows = new Set();
const closeConfirmed = new Set();
let quitting = false;
let resumeQuit = false;
app.on('before-quit', () => { quitting = true; });
ipcMain.on('window:set-unsaved', (event, unsaved) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  if (unsaved) unsavedWindows.add(win.id); else unsavedWindows.delete(win.id);
  if (process.platform === 'darwin') win.setDocumentEdited(!!unsaved);
});
ipcMain.on('window:confirm-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win) return;
  closeConfirmed.add(win.id);
  win.close();
  if (resumeQuit) { resumeQuit = false; app.quit(); }
});
ipcMain.on('window:cancel-close', () => { resumeQuit = false; });

// PROJECTS ARE FILES (2026-12-09): written and read here, only at paths
// picked in these dialogs — see projectFiles.cjs
let projectFilesBridge = null;
const projectFiles = () => {
  const filters = [{ name: 'Audacity project', extensions: [PROJECT_FILE_EXTENSION.slice(1)] }];
  const withParent = (show, options) => {
    const parent = BrowserWindow.getFocusedWindow();
    return parent ? show(parent, options) : show(options);
  };
  projectFilesBridge ??= createProjectFiles({
    storeFile: path.join(app.getPath('userData'), 'project-files.json'),
    showSaveDialog: async (defaultName) => {
      const result = await withParent(dialog.showSaveDialog, {
        title: 'Save project', buttonLabel: 'Save', filters,
        defaultPath: path.join(app.getPath('documents'), defaultName),
      });
      return result.canceled ? null : result.filePath ?? null;
    },
    showOpenDialog: async () => {
      const result = await withParent(dialog.showOpenDialog, { title: 'Open project', buttonLabel: 'Open', filters, properties: ['openFile'] });
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
  });
  return projectFilesBridge;
};
ipcMain.handle('project-files:choose-save', (_e, name) => projectFiles().chooseSave(name));
ipcMain.handle('project-files:choose-open', () => projectFiles().chooseOpen());
ipcMain.handle('project-files:write', (_e, target, bytes) => projectFiles().write(target, bytes));
ipcMain.handle('project-files:read', (_e, target) => projectFiles().read(target));
ipcMain.handle('project-files:exists', (_e, targets) => projectFiles().exists(targets));
ipcMain.handle('project-files:rename', (_e, target, name) => projectFiles().rename(target, name));
ipcMain.handle('project-files:forget', (_e, target) => projectFiles().forget(target));
ipcMain.handle('project-files:reveal', async (_e, target) => {
  const [there] = await projectFiles().exists([target]);
  if (there) shell.showItemInFolder(target);
});

// THE RECOVERY FOLDER (2026-12-09): audio that is in no project file yet,
// kept here until it is — see projectRecovery.cjs
let projectRecoveryStore = null;
const projectRecovery = () => {
  projectRecoveryStore ??= createProjectRecovery({ dir: path.join(app.getPath('userData'), 'project-recovery') });
  return projectRecoveryStore;
};
ipcMain.handle('project-recovery:write', (_e, projectId, clipId, bytes) => projectRecovery().write(projectId, clipId, bytes));
ipcMain.handle('project-recovery:read', (_e, projectId) => projectRecovery().read(projectId));
ipcMain.handle('project-recovery:clear', (_e, projectId) => projectRecovery().clear(projectId));
ipcMain.handle('project-recovery:prune', (_e, keep) => projectRecovery().prune(keep));

// THE FILES PANEL (2026-11-30): read-only, inside its own folders only — see
// fileBridge.cjs. Built on first use, since app.getPath needs a ready app.
let fileBridge = null;
const files = () => {
  fileBridge ??= createFileBridge({
    standardPlaces: () => [['music', 'Music'], ['downloads', 'Downloads'], ['desktop', 'Desktop'], ['documents', 'Documents']]
      .map(([key, name]) => ({ path: app.getPath(key), name })),
    storeFile: path.join(app.getPath('userData'), 'file-browser-folders.json'),
    pickFolder: async () => {
      const options = { properties: ['openDirectory'], buttonLabel: 'Add' };
      const parent = BrowserWindow.getFocusedWindow();
      const result = parent ? await dialog.showOpenDialog(parent, options) : await dialog.showOpenDialog(options);
      return result.canceled ? null : result.filePaths[0] ?? null;
    },
    reveal: (target) => shell.showItemInFolder(target),
  });
  return fileBridge;
};
ipcMain.handle('files:places', () => files().places());
ipcMain.handle('files:list', (_e, target) => files().list(target));
ipcMain.handle('files:read', (_e, target) => files().read(target));
ipcMain.handle('files:add-folder', () => files().addFolder());
ipcMain.handle('files:remove-folder', (_e, id) => files().removeFolder(id));
ipcMain.handle('files:reveal', (_e, target) => files().reveal(target));

/** The frameless child window a dropdown list drops into — positioned by
 *  the renderer at screen coordinates, exactly the list's size, closed by
 *  the dropdown; the native shadow draws under the opaque list. */
function dropdownPopoutOptions(parent) {
  return {
    frame: false,
    transparent: true,
    roundedCorners: false,
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    minWidth: 1,
    minHeight: 1,
    parent,
  };
}

// A dropdown inside a PANEL POPOUT opens its list window from THAT
// window's webContents, which the per-window handler above never sees —
// this app-level hook covers every webContents; the main window's own
// setWindowOpenHandler (set after creation) takes precedence there.
app.on('web-contents-created', (_event, contents) => {
  contents.setWindowOpenHandler(({ frameName }) => {
    if (frameName && frameName.startsWith('audacity-dropdown-popout')) {
      const parent = BrowserWindow.fromWebContents(contents) ?? undefined;
      return { action: 'allow', overrideBrowserWindowOptions: dropdownPopoutOptions(parent) };
    }
    return { action: 'allow' };
  });
});

// A renderer console for diagnosis: ELECTRON_REMOTE_DEBUG_PORT=9222 pnpm dev
// opens Chromium's remote-debugging port (http://localhost:9222/json)
if (process.env.ELECTRON_REMOTE_DEBUG_PORT) {
  app.commandLine.appendSwitch('remote-debugging-port', process.env.ELECTRON_REMOTE_DEBUG_PORT);
}

app.whenReady().then(async () => {
  setApplicationMenu();
  if (process.platform === 'darwin' && microphoneAccessStatus() === 'not-determined') {
    const granted = await systemPreferences.askForMediaAccess('microphone');
    console.log(`[mic] asked macOS for the microphone: ${granted ? 'granted' : 'denied'}`);
  }
  console.log(`[mic] OS access: ${microphoneAccessStatus()}`);

  // Dev mode: ELECTRON_START_URL is set by the `dev` script (which waits
  // for the Vite server before launching electron). Anything else is
  // treated as a packaged / preview build that needs the bundled static
  // server.
  const startUrl = process.env.ELECTRON_START_URL
    || (app.isPackaged ? await startLocalRendererServer() : DEV_URL);
  // Packaged builds set the relay origin inside startLocalRendererServer;
  // dev needs its own relay because Vite serves the renderer.
  if (!oauthCallbackOrigin) await startOAuthRelayServer();

  createWindow(startUrl);

  // Renderer asks for a fresh window — opens the same start URL with a
  // `newProject=1` flag so the new window auto-creates a blank project
  // on boot. Mirrors how multi-window desktop DAWs treat each project as
  // its own document window.
  ipcMain.on('window:open-new', () => {
    const sep = startUrl.includes('?') ? '&' : '?';
    createWindow(`${startUrl}${sep}newProject=1`);
  });

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow(startUrl);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
