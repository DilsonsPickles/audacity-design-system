// WHICH WINDOW A MENU COMMAND IS FOR (2026-12-03): the MAIN window of
// whichever window is in front. Electron hands a menu item's click the
// FOCUSED window, and a popout — Plot spectrum, the analyzer, a floating
// panel, a dropdown's list — is a window of its own with no menu bridge
// (the renderer's listener lives in the main window's page), so with a
// popout in front every menu command went nowhere. A popout is a CHILD of
// the window that opened it, so the command walks up to that window. With
// no window in front, a main window is looked for among them all: the
// list's first may itself be a popout.
const alive = (win) => !!win && !win.isDestroyed();

function mainOf(win) {
  let target = win;
  while (alive(target) && target.getParentWindow()) target = target.getParentWindow();
  return alive(target) ? target : null;
}

/** `focusedWindow`: what Electron gave the click (may be absent); `allWindows`: BrowserWindow.getAllWindows() */
function menuTargetWindow(focusedWindow, allWindows) {
  const fromFocus = alive(focusedWindow) ? mainOf(focusedWindow) : null;
  if (fromFocus) return fromFocus;
  for (const win of allWindows) {
    if (alive(win) && !win.getParentWindow()) return win;
  }
  return null;
}

module.exports = { menuTargetWindow };
